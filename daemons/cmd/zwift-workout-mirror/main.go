// Command zwift-workout-mirror mirrors the local Zwift Workouts folder (*.zwo)
// to the Sprocket server. The folder is the source of truth: strictly one-way.
//
// Flags: --once, --dry-run, --force-deletes.
// Environment: SPROCKET_URL and ZWIFT_SYNC_TOKEN (required),
// ZWIFT_WORKOUTS_DIR, RECONCILE_MINUTES (10), NOTIFY_CMD, LOG_FILE.
//
// The folder is polled for size/mtime changes, and a full reconcile against the
// server's manifest runs at startup and periodically.
package main

import (
	"bytes"
	"context"
	"crypto/sha256"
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
	"sort"
	"strings"
	"syscall"
	"time"
	"unicode/utf16"

	"golang.org/x/text/unicode/norm"

	"github.com/hemorej/sprocket/daemons/internal/daemon"
)

const (
	pollEvery  = 2 * time.Second
	maxXMLLen  = 256 * 1024 // UTF-16 code units, as in shared/utils/zwo.ts
	maxPathLen = 255
	maxFiles   = 100 // server cap
	maxDeletes = 200 // server cap
	maxBytes   = 900_000
)

var retryDelays = []time.Duration{time.Second, 4 * time.Second, 16 * time.Second}

type localFile struct {
	Path  string `json:"path"`
	XML   string `json:"xml"`
	Mtime string `json:"mtime"`
	hash  string
}

type syncResponse struct {
	Upserted      int `json:"upserted"`
	Unchanged     int `json:"unchanged"`
	Restored      int `json:"restored"`
	Deleted       int `json:"deleted"`
	DraftsCleared int `json:"draftsCleared"`
	Rejected      []struct {
		Path   string `json:"path"`
		Reason string `json:"reason"`
	} `json:"rejected"`
}

type mirror struct {
	root, server, token  string
	dryRun, forceDeletes bool
	client               *http.Client
	serverHashes         map[string]string // what the server is known to hold
}

// syncPath returns the NFC, '/'-separated key for a path relative to the root,
// or false if it is not a syncable .zwo. Mirrors normalizeZwoPath.
func syncPath(rel string) (string, bool) {
	p := norm.NFC.String(filepath.ToSlash(rel))
	if p == "" || len(utf16.Encode([]rune(p))) > maxPathLen || !strings.HasSuffix(strings.ToLower(p), ".zwo") {
		return "", false
	}
	if strings.Contains(p, `\`) || strings.IndexFunc(p, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
		return "", false
	}
	for _, s := range strings.Split(p, "/") {
		if s == "" || strings.HasPrefix(s, ".") {
			return "", false
		}
	}
	return p, true
}

// walk calls fn for every syncable file. Any unreadable directory is an error,
// so a partial scan can never be mistaken for deletions.
func (m *mirror) walk(fn func(path string, info fs.FileInfo)) error {
	// The trailing separator makes a symlinked root get followed.
	root := m.root + string(filepath.Separator)
	return filepath.WalkDir(root, func(abs string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if abs == root {
			return nil
		}
		if strings.HasPrefix(d.Name(), ".") {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(m.root, abs)
		if err != nil {
			return err
		}
		if p, ok := syncPath(rel); ok {
			if info, err := d.Info(); err == nil {
				fn(p, info)
			}
		}
		return nil
	})
}

func (m *mirror) read(path string) (localFile, error) {
	abs := filepath.Join(m.root, filepath.FromSlash(path))
	info, err := os.Stat(abs)
	if err != nil {
		return localFile{}, err
	}
	raw, err := os.ReadFile(abs)
	if err != nil {
		return localFile{}, err
	}
	// Invalid UTF-8 becomes U+FFFD, so the hash covers exactly what is sent.
	xml := string([]rune(string(raw)))
	if len(utf16.Encode([]rune(xml))) > maxXMLLen {
		return localFile{}, fmt.Errorf("skip %s: larger than %d chars", path, maxXMLLen)
	}
	sum := sha256.Sum256([]byte(xml))
	return localFile{
		Path:  path,
		XML:   xml,
		Mtime: info.ModTime().UTC().Format(daemon.ISOMillis),
		hash:  hex.EncodeToString(sum[:]),
	}, nil
}

// encode is JSON without HTML escaping, which would inflate XML sixfold.
func encode(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	err := enc.Encode(v)
	return buf.Bytes(), err
}

// api calls the server, retrying network errors and 5xx.
func (m *mirror) api(ctx context.Context, method, path string, body, out any) error {
	var payload []byte
	if body != nil {
		var err error
		if payload, err = encode(body); err != nil {
			return err
		}
	}
	for attempt := 0; ; attempt++ {
		permanent, err := m.try(ctx, method, path, payload, out)
		if err == nil || permanent || attempt == len(retryDelays) {
			return err
		}
		if err := daemon.Sleep(ctx, retryDelays[attempt]); err != nil {
			return err
		}
	}
}

func (m *mirror) try(ctx context.Context, method, path string, payload []byte, out any) (permanent bool, err error) {
	req, err := http.NewRequestWithContext(ctx, method, m.server+path, bytes.NewReader(payload))
	if err != nil {
		return true, err
	}
	req.Header.Set("Authorization", "Bearer "+m.token)
	req.Header.Set("User-Agent", daemon.UserAgent)
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := m.client.Do(req)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusUnauthorized:
		return true, errors.New("server rejected the token (401): check ZWIFT_SYNC_TOKEN")
	case res.StatusCode < 200 || res.StatusCode > 299:
		text, _ := io.ReadAll(io.LimitReader(res.Body, 2000))
		return res.StatusCode >= 400 && res.StatusCode < 500,
			fmt.Errorf("%s %s → %d %s", method, path, res.StatusCode, text)
	}
	return false, json.NewDecoder(res.Body).Decode(out)
}

// batches groups files greedily by count and encoded size.
func batches(files []localFile) [][]localFile {
	var out [][]localFile
	var batch []localFile
	size := 0
	for _, f := range files {
		b, _ := encode(f)
		if len(batch) > 0 && (len(batch) >= maxFiles || size+len(b) > maxBytes) {
			out, batch, size = append(out, batch), nil, 0
		}
		batch = append(batch, f)
		size += len(b)
	}
	if len(batch) > 0 {
		out = append(out, batch)
	}
	return out
}

func (m *mirror) push(ctx context.Context, files []localFile, deletes []string) error {
	if m.dryRun {
		daemon.Logf("[dry-run] would send %d file(s), %d delete(s)", len(files), len(deletes))
		for _, f := range files {
			daemon.Logf("[dry-run]   upsert %s", f.Path)
		}
		for _, d := range deletes {
			daemon.Logf("[dry-run]   delete %s", d)
		}
		return nil
	}
	for _, batch := range batches(files) {
		var res syncResponse
		if err := m.api(ctx, "POST", "/api/zwift/sync", map[string]any{"files": batch}, &res); err != nil {
			return err
		}
		rejected := map[string]bool{}
		for _, r := range res.Rejected {
			rejected[r.Path] = true
			daemon.Logf("server rejected %s: %s", r.Path, r.Reason)
		}
		for _, f := range batch {
			if !rejected[f.Path] {
				m.serverHashes[f.Path] = f.hash
			}
		}
		daemon.Logf("synced %d file(s): %d updated, %d unchanged, %d restored, %d draft(s) cleared",
			len(batch), res.Upserted, res.Unchanged, res.Restored, res.DraftsCleared)
	}
	for start := 0; start < len(deletes); start += maxDeletes {
		chunk := deletes[start:min(start+maxDeletes, len(deletes))]
		var res syncResponse
		if err := m.api(ctx, "POST", "/api/zwift/sync", map[string]any{"deletes": chunk}, &res); err != nil {
			return err
		}
		for _, d := range chunk {
			delete(m.serverHashes, d)
		}
		daemon.Logf("deleted %d file(s) on server", res.Deleted)
	}
	return nil
}

// refuseDeletes guards against an unmounted or mistyped folder.
func refuseDeletes(deletes, local, server int) bool {
	return deletes > 0 && (local == 0 || float64(deletes) > max(5, float64(server)/2))
}

func (m *mirror) reconcile(ctx context.Context, reason string) error {
	daemon.Logf("reconcile (%s)…", reason)
	local := map[string]localFile{}
	err := m.walk(func(p string, _ fs.FileInfo) {
		f, err := m.read(p)
		if err != nil {
			daemon.Logf("%v", err)
			return
		}
		local[p] = f
	})
	if err != nil {
		return err
	}

	var manifest struct {
		Files []struct {
			Path        string `json:"path"`
			ContentHash string `json:"contentHash"`
		} `json:"files"`
	}
	if err := m.api(ctx, "GET", "/api/zwift/sync/manifest", nil, &manifest); err != nil {
		return err
	}
	m.serverHashes = map[string]string{}
	for _, f := range manifest.Files {
		m.serverHashes[f.Path] = f.ContentHash
	}

	var upserts []localFile
	for p, f := range local {
		if m.serverHashes[p] != f.hash {
			upserts = append(upserts, f)
		}
	}
	sort.Slice(upserts, func(i, j int) bool { return upserts[i].Path < upserts[j].Path })
	var deletes []string
	for p := range m.serverHashes {
		if _, ok := local[p]; !ok {
			deletes = append(deletes, p)
		}
	}
	sort.Strings(deletes)

	var refused error
	if !m.forceDeletes && refuseDeletes(len(deletes), len(local), len(m.serverHashes)) {
		refused = fmt.Errorf("REFUSING %d delete(s): folder %s is empty or would remove more than half the mirror; "+
			"check it, or re-run with --force-deletes", len(deletes), m.root)
		deletes = nil
	}
	if len(upserts) == 0 && len(deletes) == 0 {
		if refused == nil {
			daemon.Logf("in sync (%d file(s))", len(local))
		}
		return refused
	}
	if err := m.push(ctx, upserts, deletes); err != nil {
		return err
	}
	return refused
}

func (m *mirror) handle(ctx context.Context, path string) error {
	f, err := m.read(path)
	if errors.Is(err, fs.ErrNotExist) {
		// Really gone, and the server has it. Other read errors never delete.
		if _, ok := m.serverHashes[path]; ok {
			return m.push(ctx, nil, []string{path})
		}
		return nil
	}
	if err != nil {
		return err
	}
	if m.serverHashes[path] == f.hash {
		return nil
	}
	return m.push(ctx, []localFile{f}, nil)
}

func (m *mirror) snapshot() (map[string]string, error) {
	snap := map[string]string{}
	err := m.walk(func(p string, info fs.FileInfo) {
		snap[p] = fmt.Sprintf("%d/%d", info.Size(), info.ModTime().UnixNano())
	})
	return snap, err
}

// changed lists paths added, removed or modified between two snapshots.
func changed(prev, next map[string]string) []string {
	var out []string
	for p, v := range next {
		if prev[p] != v {
			out = append(out, p)
		}
	}
	for p := range prev {
		if _, ok := next[p]; !ok {
			out = append(out, p)
		}
	}
	return out
}

func main() {
	once := flag.Bool("once", false, "one reconcile, then exit")
	dryRun := flag.Bool("dry-run", false, "log what would be sent; send nothing")
	force := flag.Bool("force-deletes", false, "allow deleting a large share of the mirror")
	flag.Parse()

	notify := &daemon.Notifier{Job: "zwift-workout-mirror"}
	m := &mirror{
		root:         filepath.Clean(daemon.Env("ZWIFT_WORKOUTS_DIR", daemon.HomePath("Documents/Zwift/Workouts"))),
		server:       daemon.ServerURL(),
		token:        os.Getenv("ZWIFT_SYNC_TOKEN"),
		dryRun:       *dryRun,
		forceDeletes: *force,
		client:       &http.Client{Timeout: 30 * time.Second},
		serverHashes: map[string]string{},
	}
	if m.server == "" || m.token == "" {
		notify.Fatal(errors.New("SPROCKET_URL and ZWIFT_SYNC_TOKEN must be set"))
	}
	// Snapshot before the first reconcile so changes made during it are seen.
	prev, err := m.snapshot()
	if err != nil {
		notify.Fatal(fmt.Errorf("cannot read %s (set ZWIFT_WORKOUTS_DIR): %w", m.root, err))
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	run := func(reason string) {
		if err := m.reconcile(ctx, reason); err != nil {
			notify.Fail(err)
		} else {
			notify.Reset()
		}
	}
	daemon.Logf("watching %s → %s (dry-run: %t)", m.root, m.server, m.dryRun)
	if *once {
		if err := m.reconcile(ctx, "--once"); err != nil {
			notify.Fatal(err)
		}
		return
	}
	run("startup")

	poll := time.NewTicker(pollEvery)
	full := time.NewTicker(time.Duration(daemon.EnvInt("RECONCILE_MINUTES", 10, 1)) * time.Minute)
	pending := map[string]bool{} // changed, waiting for one quiet poll
	for {
		select {
		case <-ctx.Done():
			daemon.Logf("stopped")
			return
		case <-full.C:
			run("periodic")
		case <-poll.C:
			next, err := m.snapshot()
			if err != nil {
				notify.Fail(err)
				continue
			}
			moved := map[string]bool{}
			for _, p := range changed(prev, next) {
				moved[p], pending[p] = true, true
			}
			prev = next
			for p := range pending {
				if !moved[p] {
					delete(pending, p)
					if err := m.handle(ctx, p); err != nil {
						notify.Fail(err)
					}
				}
			}
		}
	}
}
