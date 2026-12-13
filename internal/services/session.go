package services

import (
	"errors"
	"log"
	"strings"
	"time"
	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/ubus"

	"gorm.io/gorm"
)

var ErrPauseDisabled = errors.New("customer pause disabled")
var ErrSessionChanged = errors.New("session changed")
var ErrAccessPending = errors.New("network access update pending")

type sessionClock struct {
	since   time.Time
	balance int
}

var clocks = map[string]sessionClock{}
var fractions = map[string]time.Duration{}

func (c sessionClock) elapsed(now time.Time) time.Duration {
	if c.since.IsZero() {
		return 0
	}
	return max(0, now.Sub(c.since))
}

func (c sessionClock) left(seconds int, now time.Time) int {
	return max(0, seconds-int(c.elapsed(now)/time.Second))
}

func RemainingLocked(s models.TblPausedSessions) int {
	if s.Status != 0 {
		return s.Remaining
	}
	return clocks[strings.ToLower(s.MAC)].left(s.Remaining, time.Now())
}

func updateClocks(active []models.TblPausedSessions, now time.Time) {
	next := make(map[string]sessionClock, len(active))
	for _, s := range active {
		key := strings.ToLower(s.MAC)
		c, ok := clocks[key]
		if !ok {
			c.since = now.Add(-fractions[key])
			delete(fractions, key)
		}
		c.balance = s.Remaining
		next[key] = c
	}
	clocks = next
}

func SetSessionPaused(mac, ip string, id uint, paused bool) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	mac = strings.ToLower(mac)
	target := 0
	if paused {
		target = 1
	}
	var fraction time.Duration
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := checkAllowed(tx, mac); err != nil {
			return err
		}
		if id == 0 && paused {
			var settings models.TblSettings
			if err := tx.Select("pausetime").First(&settings).Error; err != nil {
				return err
			}
			if settings.PauseTime != 1 {
				return ErrPauseDisabled
			}
		}
		query := tx.Where("lower(mac)=? AND status=? AND remaining>0", mac, 1-target)
		if id != 0 {
			query = query.Where("id=?", id)
		}
		var rows []models.TblPausedSessions
		if err := query.Limit(2).Find(&rows).Error; err != nil {
			return err
		}
		if len(rows) != 1 {
			return ErrSessionChanged
		}
		s := rows[0]
		fields := map[string]any{"status": target}
		if paused {
			elapsed := clocks[mac].elapsed(time.Now())
			left := s.Remaining - int(elapsed/time.Second)
			if left <= 0 {
				return ErrSessionChanged
			}
			fields["remaining"] = left
			fraction = elapsed % time.Second
		} else if ip != "" {
			fields["ip"] = ip
		}
		res := tx.Model(&s).Where("status=?", 1-target).Updates(fields)
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return ErrSessionChanged
		}
		return nil
	})
	if err != nil {
		return err
	}
	delete(idle, mac)
	if paused {
		fractions[mac] = fraction
	}
	if SyncAccessLocked() != nil {
		return ErrAccessPending
	}
	return nil
}

func StartSessionTicker(autoPauseSecs int) {
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	nextSample := time.Now().Add(5 * time.Second)
	for range ticker.C {
		now := time.Now()
		if !now.Before(nextSample) {
			reachable := ubus.ReachableMACs()
			if err := Tick(reachable, autoPauseSecs, time.Now()); err != nil {
				log.Printf("[ticker] %v", err)
			}
			nextSample = nextSample.Add(5 * time.Second)
			if !nextSample.After(now) {
				nextSample = now.Add(5 * time.Second)
			}
		} else {
			StateMu.Lock()
			for _, c := range clocks {
				if c.left(c.balance, now) == 0 {
					if err := checkpoint(now, nil, 0, true); err != nil {
						log.Printf("[expiry] %v", err)
					}
					break
				}
			}
			StateMu.Unlock()
		}
	}
}

func Tick(reachable map[string]bool, autoPauseSecs int, now time.Time) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	return checkpoint(now, reachable, autoPauseSecs, false)
}

func checkpoint(now time.Time, reachable map[string]bool, autoPauseSecs int, expiryOnly bool) error {
	changed := false
	nextIdle := map[string]int{}
	next := map[string]sessionClock{}
	paused := map[string]time.Duration{}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		active, err := models.ActiveSessions(tx)
		if err != nil {
			return err
		}
		for _, s := range active {
			mac := strings.ToLower(s.MAC)
			c, ok := clocks[mac]
			if !ok {
				c.since = now
			}
			left := c.left(s.Remaining, now)
			if expiryOnly && left > 0 {
				continue
			}
			if reachable != nil && !reachable[mac] && autoPauseSecs > 0 {
				nextIdle[mac] = idle[mac] + 5
			}
			status := 0
			if left <= 0 || (autoPauseSecs > 0 && nextIdle[mac] >= autoPauseSecs) {
				status = 1
				changed = true
				delete(nextIdle, mac)
				if left > 0 {
					paused[mac] = c.elapsed(now) % time.Second
				}
			} else {
				c.since = c.since.Add(time.Duration(s.Remaining-left) * time.Second)
				c.balance = left
				next[mac] = c
			}
			if left != s.Remaining || status != 0 {
				if err := tx.Model(&s).Updates(map[string]any{"remaining": left, "status": status}).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return err
	}
	if !expiryOnly {
		idle = nextIdle
		clocks = next
		for mac, f := range paused {
			fractions[mac] = f
		}
	}
	if changed || retryAccess {
		return SyncAccessLocked()
	}
	return nil
}
