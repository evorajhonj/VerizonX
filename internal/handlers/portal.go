package handlers

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/services"
	"veritonfi/internal/utils"

	"gorm.io/gorm"
)

var (
	adminSessionsMu sync.RWMutex
	adminSessions   = map[string]time.Time{}
)

func newToken() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return ""
	}
	return hex.EncodeToString(b)
}

func IsAdminAuthed(r *http.Request) bool {
	c, err := r.Cookie("veritonfi_admin")
	if err != nil || c.Value == "" {
		return false
	}
	adminSessionsMu.RLock()
	exp, ok := adminSessions[c.Value]
	adminSessionsMu.RUnlock()
	return ok && time.Now().Before(exp)
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func InsertCoinHandler(w http.ResponseWriter, r *http.Request) { CoinslotStartHandler(w, r) }
func PauseHandler(w http.ResponseWriter, r *http.Request)      { toggle(w, r, 1) }
func ResumeHandler(w http.ResponseWriter, r *http.Request)     { toggle(w, r, 0) }

func toggle(w http.ResponseWriter, r *http.Request, status int) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	err := services.SetSessionPaused(mac, clientIP(r), 0, status == 1)
	if failed(w, err) {
		return
	}
	d, err := userData(mac, clientIP(r))
	if !failed(w, err) {
		success(w, "", d)
	}
}

var codePattern = regexp.MustCompile("^[A-Za-z0-9_-]{1,15}$")

func RedeemVoucherHandler(w http.ResponseWriter, r *http.Request) {
	mac := clientMAC(w, r)
	if mac == "" {
		return
	}
	code := r.PostFormValue("code")
	if code == "" {
		code = r.FormValue("voucher")
	}
	code = strings.ToUpper(strings.TrimSpace(code))
	if !codePattern.MatchString(code) {
		utils.Error(w, 400, "Invalid code")
		return
	}
	ip := clientIP(r)
	var v models.TblVouchers
	err := services.MutateClient(mac, func(tx *gorm.DB) error {
		var settings models.TblSettings
		if err := tx.Select("entervoucher").First(&settings).Error; err != nil {
			return err
		}
		if settings.EnterVoucher != 1 {
			return services.ErrDisabled
		}
		resV := tx.Where("upper(vcode)=? AND status=0", code).Limit(1).Find(&v)
		if resV.Error != nil {
			return resV.Error
		}
		if resV.RowsAffected == 0 {
			return gorm.ErrRecordNotFound
		}
		res := tx.Model(&models.TblVouchers{}).Where("upper(vcode)=? AND status=0", code).Updates(map[string]any{"status": 1, "mac": mac, "ip": ip})
		if res.Error != nil {
			return res.Error
		}
		if res.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		return services.Credit(tx, mac, ip, 0, 0, v.Minutes)
	})
	if errors.Is(err, services.ErrDisabled) {
		utils.Error(w, 403, "Voucher entry is disabled.")
		return
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		utils.Error(w, 400, "Invalid or used voucher")
		return
	}
	if failed(w, err) {
		return
	}
	if r.URL.Path == "/api/voucher" {
		http.Redirect(w, r, "/", 303)
		return
	}
	success(w, "Voucher redeemed", M{"minutes": v.Minutes})
}

func startAdminSession(w http.ResponseWriter, r *http.Request) {
	tok := newToken()
	if tok == "" {
		utils.Error(w, 500, "Token generation failed")
		return
	}
	adminSessionsMu.Lock()
	for id, exp := range adminSessions {
		if time.Now().After(exp) {
			delete(adminSessions, id)
		}
	}
	if len(adminSessions) >= 128 {
		adminSessionsMu.Unlock()
		utils.Error(w, 429, "Too many sessions")
		return
	}
	adminSessions[tok] = time.Now().Add(4 * time.Hour)
	adminSessionsMu.Unlock()

	http.SetCookie(w, &http.Cookie{
		Name:     "veritonfi_admin",
		Value:    tok,
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		Secure:   r.TLS != nil,
		MaxAge:   14400,
	})
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func AdminLogoutHandler(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie("veritonfi_admin"); err == nil && c.Value != "" {
		adminSessionsMu.Lock()
		delete(adminSessions, c.Value)
		adminSessionsMu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{
		Name:     "veritonfi_admin",
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		SameSite: http.SameSiteStrictMode,
		MaxAge:   -1,
	})
	http.Redirect(w, r, "/admin", http.StatusSeeOther)
}

func CoinslotVoucherGenerateHandler(w http.ResponseWriter, r *http.Request) {
	GenerateVoucherHandler(w, r)
}

func GenerateVoucherHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	if r.Method != "POST" {
		utils.Error(w, 405, "POST required")
		return
	}
	var body struct {
		Minutes int
		Amount  float64
	}
	form := r.URL.Path == "/admin/voucher"
	if form {
		body.Minutes, _ = strconv.Atoi(r.PostFormValue("minutes"))
	} else if json.NewDecoder(r.Body).Decode(&body) != nil {
		utils.Error(w, 400, "Invalid JSON")
		return
	}
	if body.Minutes <= 0 || body.Minutes > services.MaxMinutes || body.Amount < 0 || body.Amount > 10000000 {
		utils.Error(w, 400, "Invalid voucher")
		return
	}
	now := time.Now()
	v := models.TblVouchers{TransDate: now.Format("2006-01-02"), TransTime: now.Format("15:04:05"), UnixTime: now.Unix(), Amount: body.Amount, Minutes: body.Minutes, Upload: 2000, Download: 5000, PauseTime: 1}
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		for i := 0; i < 5; i++ {
			token := newToken()
			if token == "" {
				return errors.New("random failure")
			}
			v.VCode = strings.ToUpper(token[:15])
			var n int64
			if err := tx.Unscoped().Model(&v).Where("upper(vcode)=?", v.VCode).Count(&n).Error; err != nil {
				return err
			}
			if n == 0 {
				return tx.Create(&v).Error
			}
		}
		return errors.New("voucher collision")
	})
	if failed(w, err) {
		return
	}
	if form {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		fmt.Fprintf(w, `Voucher Created: <b>%s</b> (%d mins) <br><a href="/admin">Back</a>`, v.VCode, v.Minutes)
		return
	}
	utils.JSON(w, 200, M{"status": "success", "data": M{"vcode": v.VCode, "minutes": v.Minutes, "amount": v.Amount}, "vcode": v.VCode, "minutes": v.Minutes})
}
