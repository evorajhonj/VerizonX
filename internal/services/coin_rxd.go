package services

import (
	"errors"
	"log"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/ubus"

	"go.bug.st/serial"
	"gorm.io/gorm"
)

var ErrBlocked = errors.New("device blocked")
var ErrDisabled = errors.New("slot disabled")
var ErrSlotOffline = errors.New("Coin slot offline. Do not insert coins.")
var ErrSlotBusy = errors.New("Slot busy. Wait for your turn before inserting coins.")
var ErrSlotCooldown = errors.New("No coin received. Please wait before trying again.")

var StateMu sync.Mutex

const SlotSeconds = 30

type emptyTurns struct {
	count int
	until time.Time
}

type CoinSlotManager struct {
	history                          map[string]emptyTurns
	policy                           config.SlotPolicy
	activeMAC, activeIP              string
	started, slotExpires, lastPulse  time.Time
	debounce, pulseTimeout           time.Duration
	duration, pulses, total, minutes int
}

var CoinMgr = &CoinSlotManager{debounce: 40 * time.Millisecond, pulseTimeout: 280 * time.Millisecond}

type Slot struct {
	Amount        int    `json:"total_peso"`
	Minutes       int    `json:"equiv_minutes"`
	Seconds       int    `json:"seconds_remaining"`
	PollSeconds   int    `json:"poll_seconds,omitempty"`
	BusySeconds   int    `json:"busy_seconds,omitempty"`
	RetrySeconds  int    `json:"retry_seconds,omitempty"`
	Duration      int    `json:"connection_seconds"`
	Active        bool   `json:"timer_active"`
	ReaderOffline bool   `json:"reader_offline"`
	Data          int    `json:"data_amount"`
	Type          string `json:"type"`
}

func (m *CoinSlotManager) Snapshot(mac string) Slot {
	StateMu.Lock()
	defer StateMu.Unlock()
	return m.SnapshotLocked(mac)
}

func (m *CoinSlotManager) SnapshotLocked(mac string) Slot {
	s := Slot{PollSeconds: m.policy.Poll, Duration: SlotSeconds, ReaderOffline: !ReaderReady()}
	if mac != m.activeMAC || !time.Now().Before(m.slotExpires) {
		if h := m.history[mac]; h.count == 0 && time.Now().Before(h.until) {
			left := time.Until(h.until)
			s.RetrySeconds = int((left + time.Second - 1) / time.Second)
		}
	}
	if mac == "" || mac != m.activeMAC {
		if left := time.Until(m.slotExpires); left > 0 {
			s.Type = "busy"
			s.BusySeconds = int((left + time.Second - 1) / time.Second)
		} else {
			s.Type = "clear"
		}
		return s
	}
	s.Duration = m.duration
	if m.lastPulse.IsZero() {
		s.Duration = m.policy.First
	}
	left := time.Until(m.slotExpires)
	if left <= 0 {
		s.Type = "timer_expired"
		return s
	}
	s.Amount = m.total
	s.Minutes = m.minutes
	s.Active = true
	s.Seconds = int((left + time.Second - 1) / time.Second)
	return s
}

func SlotEnabled(s models.TblSettings) bool {
	return s.MainVendo == 1 && s.InsertCoin != "0" && !strings.EqualFold(s.InsertCoin, "Disable")
}

func checkAllowed(tx *gorm.DB, mac string) error {
	var n int64
	if err := tx.Model(&models.TblMacControl{}).Where("lower(mac)=? AND status=1 AND function=0", strings.ToLower(mac)).Count(&n).Error; err != nil {
		return err
	}
	if n > 0 {
		return ErrBlocked
	}
	return nil
}

func ReaderReady() bool {
	return SerialConnected() || (!config.Cfg.PersistNetwork && config.Cfg.SerialPort == "")
}

func (m *CoinSlotManager) ArmSlot(mac, ip string) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	mac = strings.ToLower(mac)
	if !ubus.ValidMAC(mac) {
		return errors.New("invalid MAC")
	}
	if err := checkAllowed(config.DB, mac); err != nil {
		return err
	}
	var settings models.TblSettings
	if err := config.DB.First(&settings).Error; err != nil {
		return err
	}
	if !SlotEnabled(settings) {
		return ErrDisabled
	}
	if !ReaderReady() {
		return ErrSlotOffline
	}
	now := time.Now()
	if now.Before(m.slotExpires) {
		if mac != m.activeMAC {
			return ErrSlotBusy
		}
		return nil
	}
	if h := m.history[mac]; h.count == 0 && now.Before(h.until) {
		return ErrSlotCooldown
	}
	p, err := config.ReadSlotPolicy(config.DB)
	if err != nil {
		return err
	}
	if err := m.finishLocked(); err != nil {
		return err
	}
	m.policy = p
	if m.history == nil {
		m.history = make(map[string]emptyTurns)
	}
	for key, h := range m.history {
		if !now.Before(h.until) {
			delete(m.history, key)
		}
	}
	m.started = now
	m.duration = settings.InsertWindowTime
	if m.duration < 5 || m.duration > 300 {
		m.duration = SlotSeconds
	}
	m.activeMAC = mac
	m.activeIP = ip
	m.slotExpires = now.Add(time.Duration(p.First) * time.Second)
	h := m.history[mac]
	h.count++
	if h.count >= p.Limit {
		h.count = 0
	}
	m.history[mac] = m.turnDeadline(h, m.slotExpires)
	return nil
}

func (m *CoinSlotManager) turnDeadline(h emptyTurns, end time.Time) emptyTurns {
	h.until = end.Add(24 * time.Hour)
	if h.count == 0 {
		h.until = end.Add(time.Duration(m.policy.Minutes) * time.Minute)
	}
	return h
}

func (m *CoinSlotManager) Stop(mac string, requirePayment bool) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	if mac == "" || m.activeMAC != mac {
		if m.activeMAC == "" && !requirePayment {
			return nil
		}
		return ErrSlotBusy
	}
	// Let the reader finish a multi-pulse coin without holding the session lock.
	if wait := time.Until(m.lastPulse.Add(m.pulseTimeout)); m.pulses > 0 && wait > 0 {
		started := m.started
		StateMu.Unlock()
		time.Sleep(wait)
		StateMu.Lock()
		if m.started != started || m.activeMAC != mac {
			return ErrSlotBusy
		}
		if m.pulses > 0 && time.Since(m.lastPulse) < m.pulseTimeout {
			return errors.New("coin still being counted; try again")
		}
	}
	if err := m.flushLocked(); err != nil {
		return err
	}
	if requirePayment && m.minutes == 0 {
		return errors.New("no coins inserted")
	}
	if now := time.Now(); m.lastPulse.IsZero() && now.Before(m.slotExpires) {
		m.history[mac] = m.turnDeadline(m.history[mac], now)
	}
	m.ResetLocked()
	return nil
}

func (m *CoinSlotManager) finishLocked() error {
	if err := m.flushLocked(); err != nil {
		return err
	}
	m.ResetLocked()
	return nil
}

func (m *CoinSlotManager) ResetLocked() {
	*m = CoinSlotManager{debounce: m.debounce, pulseTimeout: m.pulseTimeout, history: m.history}
}

var serialConnected atomic.Bool

func SerialConnected() bool { return serialConnected.Load() }

func (m *CoinSlotManager) StartRXDListener(portName string) {
	for {
		mode := &serial.Mode{BaudRate: 300}
		port, err := serial.Open(portName, mode)
		if err != nil {
			log.Printf("[coin_rxd] open %s failed (%v); retrying in 5s", portName, err)
			time.Sleep(5 * time.Second)
			continue
		}
		if err := port.SetReadTimeout(50 * time.Millisecond); err != nil {
			port.Close()
			log.Printf("[coin] timeout: %v", err)
			time.Sleep(5 * time.Second)
			continue
		}
		log.Printf("[coin_rxd] listening on %s (5-pin CP2102 RXD @ 300 baud)", portName)

		buf := make([]byte, 16)
		serialConnected.Store(true)
		config.Event("Coin reader connected")

		for {
			n, err := port.Read(buf)
			if err != nil {
				log.Printf("[coin] read: %v", err)
				break
			}
			if err = m.Sample(n > 0, time.Now()); err != nil {
				log.Printf("[coin] credit: %v", err)
			}
		}
		m.readerDisconnected()
		config.Event("Coin reader disconnected")
		_ = port.Close()
		time.Sleep(2 * time.Second)
	}
}

func (m *CoinSlotManager) readerDisconnected() {
	serialConnected.Store(false)
	StateMu.Lock()
	defer StateMu.Unlock()
	if err := m.flushLocked(); err != nil {
		log.Printf("[coin] pending credit on disconnect: %v", err)
	}
}

func (m *CoinSlotManager) Sample(pulse bool, now time.Time) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	if m.pulses > 0 && now.Sub(m.lastPulse) >= m.pulseTimeout {
		if err := m.flushLocked(); err != nil {
			return err
		}
	}
	if pulse && m.activeMAC != "" && !now.Before(m.started) && now.Before(m.slotExpires) && now.Sub(m.lastPulse) > m.debounce {
		m.pulses++

		m.lastPulse = now
		m.slotExpires = now.Add(time.Duration(m.duration) * time.Second)
	}
	return nil
}

func lookupRate(db *gorm.DB, pulses int) (int, int, error) {
	if pulses <= 0 || pulses > 10000 {
		return 0, 0, errors.New("invalid pulse count")
	}
	var rate models.TblRates
	res := db.Where("pulses IN (?,1) AND time > 0 AND amount >= 0", pulses).Order("pulses DESC, id ASC").Limit(1).Find(&rate)
	if res.Error != nil {
		return 0, 0, res.Error
	}
	if res.RowsAffected == 0 {
		return 0, 0, errors.New("no matching rate")
	}
	factor := pulses / rate.Pulses
	if rate.Time > MaxMinutes/factor || rate.Amount > 10000000/factor {
		return 0, 0, errors.New("invalid rate")
	}
	return factor * rate.Amount, factor * rate.Time, nil
}

func LookupRate(pulses int) (int, int) {
	a, b, _ := lookupRate(config.DB, pulses)
	return a, b
}

func (m *CoinSlotManager) flushLocked() error {
	if m.pulses == 0 {
		return nil
	}
	var amount, minutes int
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		var err error
		amount, minutes, err = lookupRate(tx, m.pulses)
		if err != nil {
			return err
		}
		return Credit(tx, m.activeMAC, m.activeIP, m.pulses, amount, minutes)
	})
	if err != nil {
		return err
	}
	delete(m.history, m.activeMAC)
	delete(idle, m.activeMAC)
	m.pulses = 0
	m.total += amount
	m.minutes += minutes
	SyncAccessLocked()
	return nil
}

const MaxMinutes = 5256000

func AddSessionTime(mac, ip string, pulses, amount, minutes int) error {
	return Mutate(func(tx *gorm.DB) error { return Credit(tx, mac, ip, pulses, amount, minutes) })
}

func Credit(tx *gorm.DB, mac, ip string, pulses, amount, minutes int) error {
	if !ubus.ValidMAC(mac) || minutes <= 0 || minutes > MaxMinutes || pulses < 0 || amount < 0 {
		return errors.New("invalid credit")
	}
	mac = strings.ToLower(mac)
	now := time.Now()
	secs := minutes * 60
	res := tx.Model(&models.TblPausedSessions{}).
		Where("lower(mac) = ?", strings.ToLower(mac)).
		Updates(map[string]any{
			"remaining": gorm.Expr("COALESCE(remaining,0) + ?", secs),
			"status":    gorm.Expr("CASE WHEN status=1 AND remaining>0 THEN 1 ELSE 0 END"),
			"ip":        ip,
		})
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected > 1 {
		return errors.New("ambiguous session")
	}
	if res.RowsAffected == 0 {
		sess := models.TblPausedSessions{
			TransDate: now.Format("2006-01-02"),
			TransTime: now.Format("15:04:05"),
			UnixTime:  now.Unix(),
			IP:        ip,
			MAC:       mac,
			Remaining: secs,
			Seen:      0,
			Status:    0,
		}
		if err := tx.Create(&sess).Error; err != nil {
			return err
		}
	}

	if pulses > 0 {
		coin := models.TblInsertCoins{
			TransDate:  now.Format("2006-01-02"),
			TransTime:  now.Format("15:04:05"),
			UnixTime:   now.Unix(),
			MAC:        mac,
			IP:         ip,
			DeviceInfo: "veritonfi",
			Pulses:     pulses,
			CoinAmt:    amount,
			Minutes:    minutes,
			TransType:  1,
			Seen:       0,
			Status:     1,
			AddOnline:  "0",
		}
		if err := tx.Create(&coin).Error; err != nil {
			return err
		}
	}
	return nil
}

func MutateClient(mac string, fn func(*gorm.DB) error) error {
	return Mutate(func(tx *gorm.DB) error {
		if err := checkAllowed(tx, mac); err != nil {
			return err
		}
		delete(idle, mac)
		return fn(tx)
	})
}

func Mutate(fn func(*gorm.DB) error) error {
	StateMu.Lock()
	defer StateMu.Unlock()
	if err := config.DB.Transaction(fn); err != nil {
		return err
	}
	SyncAccessLocked()
	return nil
}

var idle = map[string]int{}
var retryAccess bool

func SyncAccessLocked() error {
	active, err := models.ActiveSessions(config.DB)
	if err != nil {
		retryAccess = true
		return err
	}
	updateClocks(active, time.Now())
	if !config.Cfg.PersistNetwork {
		retryAccess = false
		return nil
	}
	err = syncAccess(active)
	retryAccess = err != nil
	if err != nil {
		log.Printf("[nft] access sync failed; retrying: %v", err)
	}
	return err
}

func syncAccess(active []models.TblPausedSessions) error {
	rules, err := models.MACRules(config.DB)
	if err != nil {
		return err
	}
	var allow, block []string
	for _, s := range active {
		allow = append(allow, s.MAC)
	}
	for _, r := range rules {
		switch r.Function {
		case 0:
			block = append(block, r.MAC)
		case 2:
			allow = append(allow, r.MAC)
		}
	}
	return ubus.SyncMACSets(allow, block)
}

func ResetAfterRestoreLocked() {
	CoinMgr.ResetLocked()
	CoinMgr.history = nil
	clocks = map[string]sessionClock{}
	fractions = map[string]time.Duration{}
	idle = map[string]int{}
	SyncAccessLocked()
}

func (m *CoinSlotManager) PendingLocked() bool {
	return m.pulses != 0 || time.Now().Before(m.slotExpires)
}
