package handlers

import (
	"strconv"
	"testing"
	"time"
)

func TestLoginBudgets(t *testing.T) {
	g := loginGate{peers: make(map[string]failures)}
	now := time.Now()
	for i := 0; i < 30; i++ {
		g.failure(strconv.Itoa(i/5), now)
	}
	if g.wait("seventh", now) != time.Minute {
		t.Fatal("global limit")
	}
	if g.wait("seventh", now.Add(time.Minute)) != 0 || g.wait("1", now.Add(time.Minute)) != 4*time.Minute {
		t.Fatal("incorrect limit window")
	}
	if g.wait("1", now.Add(5*time.Minute)) != 0 || len(g.peers) != 0 {
		t.Fatal("expired entries not cleared")
	}
}
