// Package daemon holds what the two Mac-side Zwift daemons share.
package daemon

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// UserAgent replaces Go's default, which the server's nginx blocklist drops.
const UserAgent = "sprocket-daemon"

// ISOMillis matches JavaScript's Date.toISOString for UTC times.
const ISOMillis = "2006-01-02T15:04:05.000Z"

// Logf writes one timestamped line to stdout (launchd redirects it to the log).
func Logf(format string, args ...any) {
	fmt.Printf("%s %s\n", time.Now().UTC().Format(ISOMillis), fmt.Sprintf(format, args...))
}

// Env returns the variable's value, or fallback when unset or empty.
func Env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

// EnvInt is Env for integers; unparseable or below min gives fallback or min.
func EnvInt(name string, fallback, min int) int {
	n, err := strconv.Atoi(os.Getenv(name))
	if err != nil {
		return fallback
	}
	if n < min {
		return min
	}
	return n
}

// HomePath joins parts onto the user's home directory.
func HomePath(parts ...string) string {
	home, _ := os.UserHomeDir()
	return filepath.Join(append([]string{home}, parts...)...)
}

// ServerURL is SPROCKET_URL without trailing slashes.
func ServerURL() string {
	return strings.TrimRight(os.Getenv("SPROCKET_URL"), "/")
}

// Sleep waits for d, returning early with an error if ctx is cancelled.
func Sleep(ctx context.Context, d time.Duration) error {
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}

// Notifier runs NOTIFY_CMD "<job>" <exit code> <log file> on failures.
// A repeated message is only sent once until Reset is called.
type Notifier struct {
	Job  string
	last string
}

// Fail reports err, unless it is a shutdown or was already reported.
func (n *Notifier) Fail(err error) {
	if errors.Is(err, context.Canceled) {
		return
	}
	Logf("error: %v", err)
	cmd := os.Getenv("NOTIFY_CMD")
	if cmd == "" || err.Error() == n.last {
		return
	}
	n.last = err.Error()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if out, runErr := exec.CommandContext(ctx, cmd, n.Job, "1", os.Getenv("LOG_FILE")).CombinedOutput(); runErr != nil {
		Logf("notifier failed: %v %s", runErr, out)
	}
}

// Reset lets the next failure notify again.
func (n *Notifier) Reset() { n.last = "" }

// Fatal reports err and exits.
func (n *Notifier) Fatal(err error) {
	n.Fail(err)
	os.Exit(1)
}
