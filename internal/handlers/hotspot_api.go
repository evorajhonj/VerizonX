package handlers

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"html"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path"
	"runtime"
	"strings"
	"time"
	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
	"veritonfi/internal/utils"

	"gorm.io/gorm"
)

type M = map[string]any

func failed(w http.ResponseWriter, err error) bool {
	if err == nil {
		return false
	}
	switch err {
	case services.ErrPauseDisabled:
		utils.Error(w, 403, "Pausing is disabled by the operator.")
		return true
	case services.ErrSessionChanged:
		utils.Error(w, 409, "Session changed. Please check your time.")
		return true
	case services.ErrSlotOffline:
		utils.Error(w, 503, err.Error())
		return true
	case services.ErrAccessPending:
		utils.Error(w, 503, "Time saved. Network access is still updating.")
		return true
	}
	if err == services.ErrBlocked {
		utils.Error(w, 403, "Device blocked")
		return true
	}
	log.Printf("[api] %v", err)
	utils.Error(w, 500, "Operation failed")
	return true
}
func success(w http.ResponseWriter, msg string, data any) {
	utils.JSON(w, 200, M{"status": "success", "data": data, "message": msg})
}

func clientMAC(w http.ResponseWriter, r *http.Request) string {
	mac := ubus.ResolveMAC(clientIP(r))
	if !ubus.ValidMAC(mac) {
		utils.Error(w, 400, "MAC not found")
		return ""
	}
	return strings.ToLower(mac)
}

func CaptiveProbeHandler(w http.ResponseWriter, r *http.Request) {
	ip := clientIP(r)
	if mac := ubus.ResolveMAC(ip); mac != "" {
		d, err := userData(mac, ip)
		if err == nil && d["connected"] == true {
			switch r.URL.Path {
			case "/generate_204", "/gen_204":
				w.WriteHeader(204)
			case "/ncsi.txt":
				fmt.Fprint(w, "Microsoft NCSI")
			case "/connecttest.txt":
				fmt.Fprint(w, "Microsoft Connect Test")
			default:
				w.Header().Set("Content-Type", "text/html")
				fmt.Fprint(w, "<HTML><HEAD><TITLE>Success</TITLE></HEAD><BODY>Success</BODY></HTML>")
			}
			return
		}
	}
	http.Redirect(w, r, "http://10.0.0.1:"+config.Cfg.ServerPort+"/", 302)
}

func publicRates() ([]models.TblRates, error) {
	var rates []models.TblRates
	err := config.DB.Order("pulses asc").Find(&rates).Error
	for i := range rates {
		rates[i].Note = html.EscapeString(rates[i].Note)
	}
	return rates, err
}

func Rates(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/datarates") {
		success(w, "", []any{})
		return
	}
	rates, err := publicRates()
	if failed(w, err) {
		return
	}
	utils.JSON(w, 200, M{"status": "success", "data": rates, "has_rates": len(rates) > 0})
}

func loadPortalSettings() (M, error) {
	var s models.TblSettings
	if err := config.DB.First(&s).Error; err != nil {
		return nil, err
	}
	rates, err := publicRates()
	if err != nil {
		return nil, err
	}
	var rows []models.Banner
	if err := config.DB.Where("is_active=1").Order("`order`").Find(&rows).Error; err != nil {
		return nil, err
	}
	banners := []M{}
	for _, row := range rows {
		url := strings.TrimLeft(row.URL, "/")
		if path.Dir(url) != "uploads/banners" || strings.ContainsAny(url, "\\\"'<>\r\n") {
			continue
		}
		if st, err := os.Stat("portal/" + url); err == nil && st.Mode().IsRegular() {
			banners = append(banners, M{"url": "/" + url})
		}
	}
	enter := "Disable"
	if s.EnterVoucher == 1 {
		enter = "Enable"
	}
	title := strings.TrimSpace(s.Title)
	if title == "" || strings.EqualFold(title, "VerizonX") || title == "VeritonFi" {
		title = "VerizonX"
	}
	announce := strings.TrimSpace(s.PortalAnnouncement)
	accent := s.PortalBackground
	if accent != "blue" && accent != "teal" {
		accent = "violet"
	}
	if s.CurrencySymbol == "" {
		s.CurrencySymbol = "₱"
	}
	data := M{"currencySymbol": s.CurrencySymbol, "rates": rates, "brandTitle": title, "portalAnnouncements": announce,
		"accent": accent, "insertEnabled": services.SlotEnabled(s), "allowPause": s.PauseTime == 1,
		"viewRates": s.ViewRates, "showRates": !strings.EqualFold(s.ViewRates, "Disable"), "enterVoucherCode": enter, "buyTime": "Enable", "buyVoucher": "Disable",
		"timesessionmerge": s.TimeSessionMerge, "timeSessionMerge": s.TimeSessionMerge, "insertCoinAutoClaim": "OFF",
		"banners": banners, "bannerSettings": M{"sliderInterval": s.SliderInterval, "sliderActive": s.SliderActive == 1}}
	return data, nil
}

func PortalSettingsHandler(w http.ResponseWriter, r *http.Request) {
	data, err := loadPortalSettings()
	if !failed(w, err) {
		utils.JSON(w, 200, M{"status": "success", "data": data, "currency_symbol": data["currencySymbol"], "rates": data["rates"]})
	}
}

func ResetChecking(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	if failed(w, config.DB.Exec("UPDATE tbl_transactions SET checking=0 WHERE lower(mac)=? AND checking=1 AND deleted_at IS NULL", mac).Error) {
		return
	}
	success(w, "", nil)
}

func Device(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	var s models.TblSettings
	if failed(w, config.DB.First(&s).Error) {
		return
	}
	id := fmt.Sprintf("%x", sha256.Sum256([]byte(mac)))[:32]
	utils.JSON(w, 200, M{"status": "success", "device_id": id, "mac_updated": false, "is_new": r.Header.Get("X-Device-ID") != id,
		"coin_slot_id": 1, "network_label": "WiFi", "network": "lan", "coinslot_name": "Main Vendo", "coinslot_enabled": s.MainVendo == 1, "insert_coin_enabled": services.SlotEnabled(s), "mainvendo_enabled": s.MainVendo, "available_coinslots": []any{}})
}

func userData(mac, ip string) (M, error) {
	services.StateMu.Lock()
	defer services.StateMu.Unlock()
	var sess models.TblPausedSessions
	var rules []models.TblMacControl
	var s models.TblSettings
	var checking int
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("lower(mac)=?", mac).Limit(1).Find(&sess).Error; err != nil {
			return err
		}
		if err := tx.Where("lower(mac)=? AND status=1", mac).Find(&rules).Error; err != nil {
			return err
		}
		if err := tx.First(&s).Error; err != nil {
			return err
		}
		return tx.Raw("SELECT EXISTS(SELECT 1 FROM tbl_transactions WHERE lower(mac)=? AND checking=1 AND deleted_at IS NULL)", mac).Scan(&checking).Error
	})
	if err != nil {
		return nil, err
	}
	vip, blocked := false, false
	for _, rule := range rules {
		vip = vip || rule.Function == 2
		blocked = blocked || rule.Function == 0
	}
	sess.Remaining = services.RemainingLocked(sess)
	paused := !blocked && !vip && sess.Status == 1 && sess.Remaining > 0
	connected := !blocked && (vip || sess.Status == 0 && sess.Remaining > 0)
	status, pause, left := 0, 0, 0
	if connected {
		status = 1
	}
	if paused {
		pause = 1
		left = sess.Remaining
	}
	sessions := []M{}
	if sess.Remaining > 0 {
		state := 1
		if paused {
			state = 3
		}
		sessions = append(sessions, M{"id": sess.ID, "type": "time", "status": state, "remainingTime": sess.Remaining})
	}
	slot := services.CoinMgr.SnapshotLocked(mac)
	return M{"blocked": blocked, "allowPause": s.PauseTime == 1, "insertEnabled": services.SlotEnabled(s), "readerReady": services.ReaderReady(), "ip": ip, "mac": mac, "status": status, "remaining": sess.Remaining, "remainingTime": sess.Remaining, "remainingCredit": 0, "paused": paused, "connected": connected, "status_code": sess.Status,
		"pauseStatus": pause, "pauseRemaining": left, "pauseTimeLimit": s.PauseTimeLimit, "Mode": 0, "expiryTime": 0, "mainvendo_enabled": s.MainVendo, "is_allowed_mac": vip && !blocked,
		"slotPollSeconds": slot.PollSeconds, "slotBusySeconds": slot.BusySeconds, "slotRetrySeconds": slot.RetrySeconds, "totalPeso": slot.Amount, "equivMinutes": slot.Minutes, "dataAmount": 0, "uploaded": 0, "downloaded": 0, "checking": checking, "cpoints": 0, "timeSession": sessions}, nil
}

func AuthenticatePortalUser(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	d, err := userData(mac, clientIP(r))
	if failed(w, err) {
		return
	}
	success(w, "", d)
}

func PortalUserVoucherList(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	var vouchers []models.TblVouchers
	if failed(w, config.DB.Where("lower(mac)=? AND status=0", mac).Order("id desc").Limit(20).Find(&vouchers).Error) {
		return
	}
	list := []M{}
	for _, v := range vouchers {
		if codePattern.MatchString(v.VCode) {
			list = append(list, M{"vcode": v.VCode, "minutes": v.Minutes, "amount": v.Amount})
		}
	}
	utils.JSON(w, 200, M{"status": "success", "data": list, "vouchers": list})
}

func CoinslotStartHandler(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	if err := services.CoinMgr.ArmSlot(mac, clientIP(r)); err != nil {
		if err == services.ErrSlotCooldown {
			w.Header().Set("Retry-After", fmt.Sprint(services.CoinMgr.Snapshot(mac).RetrySeconds))
			utils.Error(w, http.StatusTooManyRequests, err.Error())
			return
		}
		if err == services.ErrDisabled {
			utils.Error(w, 403, "Slot disabled")
			return
		}
		if err != services.ErrSlotBusy {
			failed(w, err)
			return
		}
		utils.JSON(w, 409, M{"status": "error", "data": M{"status": "busy"}, "message": err.Error()})
		return
	}
	slot := services.CoinMgr.Snapshot(mac)
	utils.JSON(w, 200, M{"status": "success", "msg": "Slot armed", "timeout": slot.Duration, "mac": mac, "data": slot})
}

func CoinslotCountHandler(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	success(w, "", services.CoinMgr.Snapshot(mac))
}

func CoinslotStopHandler(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	finalize := strings.HasSuffix(r.URL.Path, "session-generate")
	if finalize && r.URL.Query().Get("type") != "time" {
		utils.Error(w, 400, "Only time purchases supported")
		return
	}
	if err := services.CoinMgr.Stop(mac, finalize); err != nil {
		utils.Error(w, 409, err.Error())
		return
	}
	success(w, "Slot stopped", M{"session_merged": true})
}

func SSEPortalHandler(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	f, ok := w.(http.Flusher)
	if !ok {
		utils.Error(w, 500, "Streaming unsupported")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	last := -1
	for {
		event := "status"
		var payload any
		if strings.HasSuffix(r.URL.Path, "coinslot") {
			s := services.CoinMgr.Snapshot(mac)
			if s.Active {
				s.Type = "timer"
				if last < 0 {
					s.Type = "init"
				} else if last != s.Amount {
					s.Type = "coin"
				}
				last = s.Amount
			}
			event = s.Type
			payload = s
		} else {
			d, err := userData(mac, clientIP(r))
			if err != nil {
				return
			}
			payload = M{"status": "success", "data": d}
		}
		b, err := json.Marshal(payload)
		if err != nil {
			return
		}
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(10 * time.Second))
		if _, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, b); err != nil {
			return
		}
		f.Flush()
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
		}
	}
}

func AdminRatesHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	db := config.GetDatabase()
	if r.Method == http.MethodGet {
		var rates []models.TblRates
		if failed(w, db.Order("pulses asc").Find(&rates).Error) {
			return
		}
		utils.JSON(w, http.StatusOK, map[string]any{"rates": rates})
		return
	}
	var req struct {
		Pulses   int    `json:"pulses"`
		Amount   int    `json:"amount"`
		Minutes  int    `json:"minutes"`
		Upload   int    `json:"upload"`
		Download int    `json:"download"`
		Note     string `json:"note"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.Pulses <= 0 || req.Minutes <= 0 || req.Minutes > services.MaxMinutes || req.Amount < 0 || req.Pulses > 10000 || req.Amount > 10000000 || !utils.ValidRates(req.Download, req.Upload) {
		utils.Error(w, http.StatusBadRequest, "Invalid rate payload")
		return
	}

	err := db.Transaction(func(tx *gorm.DB) error {
		var rate models.TblRates
		res := tx.Where("pulses=?", req.Pulses).Limit(1).Find(&rate)
		if res.Error != nil {
			return res.Error
		}
		rate.Pulses = req.Pulses
		rate.Amount = req.Amount
		rate.Time = req.Minutes
		rate.Note = req.Note
		rate.TDays = req.Minutes / 1440
		rate.THours = req.Minutes / 60 % 24
		rate.TMinutes = req.Minutes % 60
		rate.Download = req.Download
		rate.Upload = req.Upload
		return tx.Save(&rate).Error
	})
	if !failed(w, err) {
		success(w, "saved", nil)
	}
}

func AdminSQMHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	var req struct {
		BandwidthKbps int `json:"bandwidth_kbps"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.BandwidthKbps < 1000 || !utils.ValidRates(req.BandwidthKbps, 0) {
		utils.Error(w, http.StatusBadRequest, "bandwidth_kbps must be >= 1000")
		return
	}
	if !config.Cfg.PersistNetwork {
		utils.Error(w, 503, "Networking disabled")
		return
	}
	if err := utils.ApplySQM(config.Cfg.LANInterface, req.BandwidthKbps); err != nil {
		utils.Error(w, http.StatusInternalServerError, err.Error())
		return
	}
	utils.JSON(w, http.StatusOK, map[string]any{"status": "applied", "bandwidth_kbps": req.BandwidthKbps})
}

func appliancePower(command string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return exec.CommandContext(ctx, command).Run()
}

func SystemPowerHandler(action string) http.HandlerFunc {
	return powerHandler(action, func(command string) error {
		if runtime.GOOS != "linux" || !config.Cfg.PersistNetwork || os.Getenv("ADMIN_DIR") != "/etc/veritonfi" {
			return fmt.Errorf("not an appliance")
		}
		if _, err := os.Stat("/etc/init.d/veritonfi"); err != nil {
			return err
		}
		return appliancePower(command)
	})
}

func powerHandler(action string, run func(string) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !IsAdminAuthed(r) {
			utils.Error(w, http.StatusUnauthorized, "Unauthorized")
			return
		}
		cmd := map[string]string{"reboot": "/sbin/reboot", "shutdown": "/sbin/poweroff"}[action]
		if cmd == "" || r.Method != http.MethodPost {
			utils.Error(w, 405, "Invalid power action")
			return
		}
		services.StateMu.Lock()
		defer services.StateMu.Unlock()
		if services.CoinMgr.PendingLocked() {
			utils.Error(w, 409, "Finish the current coin session first.")
			return
		}
		config.Event("Power requested: " + action)
		if err := run(cmd); err != nil {
			log.Printf("[power] %s: %v", action, err)
			config.Event("Power command failed: " + action)
			utils.Error(w, 503, "Power command failed. Check the hotspot console.")
			return
		}
		utils.JSON(w, http.StatusAccepted, map[string]string{"status": action + " requested"})
	}
}
