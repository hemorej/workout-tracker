package main

import (
	"testing"
	"time"
)

func TestIsFinalized(t *testing.T) {
	done := make([]byte, 14+10+2)
	done[0], done[4] = 14, 10
	running := make([]byte, len(done))
	running[0] = 14
	if !isFinalized(done) {
		t.Error("finished file not recognised")
	}
	if isFinalized(running) || isFinalized(done[:len(done)-1]) || isFinalized(nil) {
		t.Error("unfinished file accepted")
	}
}

func TestWithinBackfill(t *testing.T) {
	now := time.Date(2026, 12, 2, 12, 0, 0, 0, time.Local)
	if !withinBackfill("2026-11-30-18-00-00.fit", 2, now) {
		t.Error("recent ride excluded")
	}
	if withinBackfill("2026-11-28-18-00-00.fit", 2, now) || withinBackfill("inProgressActivity.fit", 2, now) {
		t.Error("old or unrelated file included")
	}
}
