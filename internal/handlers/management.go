package handlers

import (
	"encoding/json"
	"gorm.io/gorm"
	"net/http"
	"strconv"
	"strings"

	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
	"veritonfi/internal/utils"
)

var collections = map[string]struct{ table, columns string }{
	"users":    {"tbl_pausedsessions", "mac ip remaining status transdate transtime"},
	"vouchers": {"tbl_vouchers", "vcode minutes amount status transdate transtime"},
	"coins":    {"tbl_insertcoins", "transdate transtime coinamt minutes mac addonline"},
	"logs":     {"tbl_debug", "transdate transtime msg"},
}

func AdminRecords(w http.ResponseWriter, r *http.Request) {
	key := r.URL.Query().Get("module")
	c, ok := collections[key]
	if !ok {
		utils.Error(w, 404, "Unknown module")
		return
	}
	query := config.DB.Table(c.table).Where("deleted_at IS NULL")
	if key == "users" {
		query = query.Where("remaining>0")
	}
	offset := 0
	if raw := r.URL.Query().Get("offset"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 0 || n > 10000000 {
			utils.Error(w, 400, "Invalid page")
			return
		}
		offset = n
	}
	columns := strings.Fields(c.columns)
	rows := []map[string]any{}
	if failed(w, query.Select(append([]string{"id"}, columns...)).Order("id DESC").Limit(51).Offset(offset).Find(&rows).Error) {
		return
	}
	utils.JSON(w, 200, M{"columns": columns, "more": len(rows) > 50, "rows": rows[:min(50, len(rows))]})
}

func AdminSession(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID          uint
		MAC, Action string
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil || req.ID == 0 || !ubus.ValidMAC(req.MAC) || (req.Action != "pause" && req.Action != "resume") {
		utils.Error(w, 400, "Invalid session")
		return
	}
	err := services.SetSessionPaused(req.MAC, "", req.ID, req.Action == "pause")
	if !failed(w, err) {
		config.Event("Session action: " + req.Action)
		success(w, "Session updated", nil)
	}
}

func AdminPreferences(w http.ResponseWriter, r *http.Request) {
	var s models.TblSettings
	if failed(w, config.DB.First(&s).Error) {
		return
	}
	if r.Method == "GET" {
		p, err := config.ReadSlotPolicy(config.DB)
		if failed(w, err) {
			return
		}
		title := strings.TrimSpace(s.Title)
		if title == "" || strings.EqualFold(title, "VerizonX") || title == "VeritonFi" {
			title = "VerizonX"
		}
		utils.JSON(w, 200, M{"title": title, "announcement": s.PortalAnnouncement, "accent": s.PortalBackground,
			"allowPause": s.PauseTime == 1, "showRates": !strings.EqualFold(s.ViewRates, "Disable"), "enterVoucher": s.EnterVoucher == 1,
			"main": s.MainVendo == 1, "insert": s.InsertCoin != "0" && !strings.EqualFold(s.InsertCoin, "Disable"),
			"window": s.InsertWindowTime, "attempts": p.Limit, "cooldown": p.Minutes, "first": p.First, "poll": p.Poll})
		return
	}
	var req struct {
		Section, Title, Announcement, Accent              string
		Main, Insert, ShowRates, EnterVoucher, AllowPause *bool
		Window                                            int
		Attempts, Cooldown, First, Poll                   *int
	}
	if json.NewDecoder(r.Body).Decode(&req) != nil {
		utils.Error(w, 400, "Invalid settings")
		return
	}
	bit := func(b bool) int {
		if b {
			return 1
		}
		return 0
	}
	var changes M
	switch req.Section {
	case "design":
		if strings.TrimSpace(req.Title) != "" && len([]rune(req.Title)) <= 25 && len([]rune(req.Announcement)) <= 255 &&
			(req.Accent == "violet" || req.Accent == "blue" || req.Accent == "teal") {
			changes = M{"title": strings.TrimSpace(req.Title), "portalannouncement": strings.TrimSpace(req.Announcement), "portalbackground": req.Accent}
		}
	case "portal":
		if req.ShowRates != nil && req.EnterVoucher != nil {
			rates := "Disable"
			if *req.ShowRates {
				rates = "Enable"
			}
			changes = M{"viewrates": rates, "entervoucher": bit(*req.EnterVoucher)}
			if req.AllowPause != nil {
				changes["pausetime"] = bit(*req.AllowPause)
			}
		}
	case "slot":
		if req.Main != nil && req.Insert != nil && req.Window >= 5 && req.Window <= 300 {
			changes = M{"mainvendo": bit(*req.Main), "insertcoin": strconv.Itoa(bit(*req.Insert)), "insertwindowtime": req.Window}
		}

	}
	if len(changes) == 0 {
		utils.Error(w, 400, "Check the settings and try again.")
		return
	}
	if req.Section == "slot" {
		for _, field := range []struct {
			value    *int
			min, max int
		}{{req.Attempts, 1, 100}, {req.Cooldown, 1, 60}, {req.First, 5, 300}, {req.Poll, 2, 30}} {
			if field.value != nil && (*field.value < field.min || *field.value > field.max) {
				utils.Error(w, 400, "Check the coin limits and timers.")
				return
			}
		}
	}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&s).Updates(changes).Error; err != nil {
			return err
		}
		if req.Section != "slot" {
			return nil
		}
		return tx.Exec("UPDATE tbl_slot_policy SET attempts=coalesce(?,attempts), cooldown=coalesce(?,cooldown), first_seconds=coalesce(?,first_seconds), poll_seconds=coalesce(?,poll_seconds) WHERE id=1", req.Attempts, req.Cooldown, req.First, req.Poll).Error
	})
	if !failed(w, err) {
		config.Event("Settings saved: " + req.Section)
		success(w, "Saved", nil)
	}
}
