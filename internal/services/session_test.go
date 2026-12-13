package services

import (
	"testing"
	"time"
	"veritonfi/internal/models"
)

func TestFractionalBalanceSurvivesResumeAndCredit(t *testing.T) {
	oldClocks, oldFractions := clocks, fractions
	defer func() { clocks, fractions = oldClocks, oldFractions }()
	mac := "02:00:00:00:00:01"
	now := time.Now()
	clocks = map[string]sessionClock{}
	fractions = map[string]time.Duration{mac: 750 * time.Millisecond}
	active := []models.TblPausedSessions{{MAC: mac, Remaining: 60}}
	updateClocks(active, now)
	if clocks[mac].left(60, now.Add(250*time.Millisecond)) != 59 {
		t.Fatal("resume reset fractional time")
	}
	active[0].Remaining += 60
	updateClocks(active, now.Add(2*time.Second))
	if clocks[mac].left(120, now.Add(3250*time.Millisecond)) != 116 {
		t.Fatal("credit reset active clock")
	}
	if clocks[mac].left(120, now.Add(130*time.Second)) != 0 {
		t.Fatal("negative balance")
	}
}
