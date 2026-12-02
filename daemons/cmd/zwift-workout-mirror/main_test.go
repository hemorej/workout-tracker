package main

import (
	"strings"
	"testing"
)

func TestSyncPath(t *testing.T) {
	for in, want := range map[string]string{
		"123/a.zwo":      "123/a.zwo",
		"123/A.ZWO":      "123/A.ZWO",
		"é.zwo":         "é.zwo", // NFD → NFC
		".hidden.zwo":    "",
		"../a.zwo":       "",
		"123/.tmp/a.zwo": "",
		"123/a.fit":      "",
		"123/a\x01.zwo":  "",
	} {
		if got, _ := syncPath(in); got != want {
			t.Errorf("syncPath(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestRefuseDeletes(t *testing.T) {
	cases := []struct {
		deletes, local, server int
		want                   bool
	}{
		{0, 0, 0, false}, {1, 0, 1, true}, {5, 1, 6, false}, {6, 4, 10, true}, {10, 30, 40, false},
	}
	for _, c := range cases {
		if got := refuseDeletes(c.deletes, c.local, c.server); got != c.want {
			t.Errorf("refuseDeletes(%+v) = %t", c, got)
		}
	}
}

func TestBatchesRespectCaps(t *testing.T) {
	files := make([]localFile, 250)
	if got := len(batches(files)); got != 3 {
		t.Errorf("by count: %d batches, want 3", got)
	}
	big := localFile{XML: strings.Repeat("<", 400_000)}
	if got := len(batches([]localFile{big, big, big})); got != 2 {
		t.Errorf("by size: %d batches, want 2", got)
	}
}
