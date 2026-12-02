// Command zwift-ride-uploader uploads each newly finished Zwift ride's FIT file
// to the Sprocket server, which logs it as a workout.
//
// Flags: --once, --dry-run, --baseline (mark every file as seen, upload nothing).
// Environment: SPROCKET_URL and ZWIFT_ACTIVITY_TOKEN (required),
// ZWIFT_ACTIVITIES_DIR, ZWIFT_ACTIVITIES_STATE, BACKFILL_DAYS (2),
// RECONCILE_MINUTES (10), NOTIFY_CMD, LOG_FILE.
//
// Only Zwift's own YYYY-MM-DD-HH-MM-SS.fit names count. That name is LOCAL time
// and gives the ride's calendar day; the FIT only has UTC timestamps.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"syscall"
	"time"

	"github.com/hemorej/sprocket/daemons/internal/daemon"
)

const (
	pollEvery   = 2 * time.Second
	settle      = 5 * time.Second // quiet time after a change
	stableCheck = 3 * time.Second // size must not change across this gap
	recheck     = time.Minute
	maxBytes    = 8_000_000 // server cap
)

var (
	retryDelays = []time.Duration{5 * time.Second, 30 * time.Second, 2 * time.Minute}
	nameRe      = regexp.MustCompile(`^(\d{4}-\d{2}-\d{2})-\d{2}-\d{2}-\d{2}\.fit$`)
	errRejected = errors.New("server rejected the file")
)

type entry struct {
	Hash    string `json:"hash"`
	Outcome string `json:"outcome"` // uploaded | rejected | baseline
}

// state keeps the JSON shape of the file the previous TypeScript daemon wrote.
type state struct {
	Files map[string]entry `json:"files"`
}

type activityResponse struct {
	WorkoutID  int     `json:"workoutId"`
	Created    bool    `json:"created"`
	Name       string  `json:"name"`
	NameSource string  `json:"nameSource"`
	TSS        float64 `json:"tss"`
}

type uploader struct {
	root, statePath, server, token string
	once, dryRun, firstRun         bool
	backfillDays                   int
	state                          state
	client                         *http.Client
	due                            map[string]time.Time // files to look at, and when
}

// loadState treats a missing or corrupt file as a first run, but fails on any
// other read error rather than overwrite a state file it could not read.
func (u *uploader) loadState() error {
	u.state = state{}
	raw, err := os.ReadFile(u.statePath)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		u.firstRun = true
	case err != nil:
		return err
	case json.Unmarshal(raw, &u.state) != nil:
		u.firstRun, u.state = true, state{}
	}
	if u.state.Files == nil {
		u.state.Files = map[string]entry{}
	}
	return nil
}

func (u *uploader) saveState() error {
	raw, err := json.MarshalIndent(u.state, "", "  ")
	if err != nil {
		return err
	}
	tmp := u.statePath + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, u.statePath)
}

// isFinalized reports whether Zwift has finished the file: the header's data
// size stays 0 during a ride, then equals length minus header and 2-byte CRC.
func isFinalized(b []byte) bool {
	if len(b) < 14 {
		return false
	}
	size := int64(binary.LittleEndian.Uint32(b[4:8]))
	return size > 0 && int64(b[0])+size+2 == int64(len(b))
}

// withinBackfill is a day-granular age check on the date in the filename.
func withinBackfill(name string, days int, now time.Time) bool {
	m := nameRe.FindStringSubmatch(name)
	if m == nil {
		return false
	}
	day, err := time.ParseInLocation("2006-01-02", m[1], time.Local)
	return err == nil && now.Sub(day) <= time.Duration(days+1)*24*time.Hour
}

// upload posts the file, retrying network errors and 5xx.
func (u *uploader) upload(ctx context.Context, data []byte, rideDate string) (activityResponse, error) {
	for attempt := 0; ; attempt++ {
		res, permanent, err := u.try(ctx, data, rideDate)
		if err == nil || permanent || attempt == len(retryDelays) {
			return res, err
		}
		if err := daemon.Sleep(ctx, retryDelays[attempt]); err != nil {
			return res, err
		}
	}
}

func (u *uploader) try(ctx context.Context, data []byte, rideDate string) (out activityResponse, permanent bool, err error) {
	req, err := http.NewRequestWithContext(ctx, "POST", u.server+"/api/zwift/activity", bytes.NewReader(data))
	if err != nil {
		return out, true, err
	}
	req.Header.Set("Authorization", "Bearer "+u.token)
	req.Header.Set("User-Agent", daemon.UserAgent)
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set("X-Ride-Date", rideDate)
	res, err := u.client.Do(req)
	if err != nil {
		return out, false, err
	}
	defer res.Body.Close()
	if res.StatusCode >= 200 && res.StatusCode <= 299 {
		return out, false, json.NewDecoder(res.Body).Decode(&out)
	}
	text, _ := io.ReadAll(io.LimitReader(res.Body, 2000))
	switch code := res.StatusCode; {
	case code == http.StatusUnauthorized:
		return out, true, errors.New("server rejected the token (401): check ZWIFT_ACTIVITY_TOKEN")
	case code == http.StatusUnprocessableEntity || code == http.StatusRequestEntityTooLarge:
		return out, true, fmt.Errorf("%w: %d %s", errRejected, code, text)
	default:
		return out, code >= 400 && code < 500, fmt.Errorf("upload → %d %s", code, text)
	}
}

// readSettled reads the file once its size has stopped changing.
func readSettled(ctx context.Context, abs string) ([]byte, bool) {
	first, err := os.Stat(abs)
	if err != nil || daemon.Sleep(ctx, stableCheck) != nil {
		return nil, false
	}
	second, err := os.Stat(abs)
	if err != nil || first.Size() != second.Size() || second.Size() == 0 {
		return nil, false
	}
	data, err := os.ReadFile(abs)
	return data, err == nil
}

// postpone rechecks recent files soon: the last write of a ride may be the only
// change. No state entry is written, so the periodic scan retries too.
func (u *uploader) postpone(name, reason string) {
	if !u.once && withinBackfill(name, u.backfillDays, time.Now()) {
		daemon.Logf("%s: %s, rechecking in %s", name, reason, recheck)
		u.due[name] = time.Now().Add(recheck)
		return
	}
	daemon.Logf("%s: %s, will retry on the next scan", name, reason)
}

func (u *uploader) handle(ctx context.Context, name string) error {
	m := nameRe.FindStringSubmatch(name)
	if m == nil {
		return nil
	}
	data, ok := readSettled(ctx, filepath.Join(u.root, name))
	switch {
	case !ok:
		u.postpone(name, "not readable/settled yet")
		return nil
	case len(data) > maxBytes:
		daemon.Logf("%s: %d bytes exceeds the %d cap, skipped", name, len(data), maxBytes)
		return nil
	case !isFinalized(data):
		u.postpone(name, "ride not finished")
		return nil
	}
	sum := sha256.Sum256(data)
	hash := hex.EncodeToString(sum[:])
	if u.state.Files[name].Hash == hash {
		return nil
	}
	if u.dryRun {
		daemon.Logf("[dry-run] would upload %s (%d bytes, ride date %s)", name, len(data), m[1])
		return nil
	}
	res, err := u.upload(ctx, data, m[1])
	switch {
	case errors.Is(err, errRejected):
		// Retrying the same bytes can't help.
		u.state.Files[name] = entry{hash, "rejected"}
		daemon.Logf("%s: %v, won't retry", name, err)
	case err != nil:
		return err
	default:
		u.state.Files[name] = entry{hash, "uploaded"}
		verb := "updated"
		if res.Created {
			verb = "created"
		}
		daemon.Logf("%s: %s workout #%d %q (%s), TSS %g", name, verb, res.WorkoutID, res.Name, res.NameSource, res.TSS)
	}
	return u.saveState()
}

func (u *uploader) names() ([]string, error) {
	entries, err := os.ReadDir(u.root) // sorted by name
	if err != nil {
		return nil, err
	}
	var out []string
	for _, e := range entries {
		if nameRe.MatchString(e.Name()) {
			out = append(out, e.Name())
		}
	}
	return out, nil
}

// markSeen records files without uploading them, leaving existing entries.
func (u *uploader) markSeen(names []string, keep func(string) bool) int {
	n := 0
	for _, name := range names {
		if _, ok := u.state.Files[name]; !ok && !keep(name) {
			u.state.Files[name] = entry{Outcome: "baseline"}
			n++
		}
	}
	return n
}

func (u *uploader) reconcile(ctx context.Context, reason string) error {
	daemon.Logf("reconcile (%s)…", reason)
	names, err := u.names()
	if err != nil {
		return err
	}
	recent := func(n string) bool { return withinBackfill(n, u.backfillDays, time.Now()) }
	if u.firstRun {
		marked := u.markSeen(names, recent)
		u.firstRun = false
		if !u.dryRun {
			if err := u.saveState(); err != nil {
				return err
			}
		}
		daemon.Logf("first run: marked %d older file(s) as seen, considering the last %d day(s)", marked, u.backfillDays)
	}
	pending := 0
	for _, n := range names {
		e, ok := u.state.Files[n]
		if ok && !(e.Outcome == "rejected" && recent(n)) {
			continue
		}
		pending++
		if err := u.handle(ctx, n); err != nil {
			return err
		}
	}
	if pending == 0 {
		daemon.Logf("nothing new")
	}
	return nil
}

func (u *uploader) snapshot() (map[string]string, error) {
	names, err := u.names()
	if err != nil {
		return nil, err
	}
	snap := map[string]string{}
	for _, n := range names {
		if info, err := os.Stat(filepath.Join(u.root, n)); err == nil {
			snap[n] = fmt.Sprintf("%d/%d", info.Size(), info.ModTime().UnixNano())
		}
	}
	return snap, nil
}

func main() {
	once := flag.Bool("once", false, "one reconcile, then exit")
	dryRun := flag.Bool("dry-run", false, "log what would be uploaded; send nothing")
	baseline := flag.Bool("baseline", false, "mark every existing file as seen, upload nothing, exit")
	flag.Parse()

	notify := &daemon.Notifier{Job: "zwift-ride-uploader"}
	u := &uploader{
		root:         daemon.Env("ZWIFT_ACTIVITIES_DIR", daemon.HomePath("Documents/Zwift/Activities")),
		statePath:    daemon.Env("ZWIFT_ACTIVITIES_STATE", daemon.HomePath(".sprocket-zwift-activities.json")),
		server:       daemon.ServerURL(),
		token:        os.Getenv("ZWIFT_ACTIVITY_TOKEN"),
		once:         *once,
		dryRun:       *dryRun,
		backfillDays: daemon.EnvInt("BACKFILL_DAYS", 2, 0),
		// The server may spend ~40 s waiting for Strava to receive the ride.
		client: &http.Client{Timeout: 2 * time.Minute},
		due:    map[string]time.Time{},
	}
	if u.server == "" || u.token == "" {
		notify.Fatal(errors.New("SPROCKET_URL and ZWIFT_ACTIVITY_TOKEN must be set"))
	}
	prev, err := u.snapshot()
	if err != nil {
		notify.Fatal(fmt.Errorf("cannot read %s (set ZWIFT_ACTIVITIES_DIR): %w", u.root, err))
	}
	if err := u.loadState(); err != nil {
		notify.Fatal(err)
	}
	if *baseline {
		names, err := u.names()
		if err != nil {
			notify.Fatal(err)
		}
		marked := u.markSeen(names, func(string) bool { return false })
		if err := u.saveState(); err != nil {
			notify.Fatal(err)
		}
		daemon.Logf("baseline: marked %d existing file(s) as seen (%d total) → %s", marked, len(names), u.statePath)
		return
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	daemon.Logf("watching %s → %s (dry-run: %t)", u.root, u.server, u.dryRun)
	if *once {
		if err := u.reconcile(ctx, "--once"); err != nil {
			notify.Fatal(err)
		}
		return
	}
	run := func(reason string) {
		if err := u.reconcile(ctx, reason); err != nil {
			notify.Fail(err)
		} else {
			notify.Reset()
		}
	}
	run("startup")

	poll := time.NewTicker(pollEvery)
	full := time.NewTicker(time.Duration(daemon.EnvInt("RECONCILE_MINUTES", 10, 1)) * time.Minute)
	for {
		select {
		case <-ctx.Done():
			daemon.Logf("stopped")
			return
		case <-full.C:
			run("periodic")
		case <-poll.C:
			next, err := u.snapshot()
			if err != nil {
				notify.Fail(err)
				continue
			}
			for n, v := range next {
				if prev[n] != v {
					u.due[n] = time.Now().Add(settle)
				}
			}
			prev = next
			for n, at := range u.due {
				if time.Now().After(at) {
					delete(u.due, n)
					if err := u.handle(ctx, n); err != nil {
						notify.Fail(err)
					}
				}
			}
		}
	}
}
