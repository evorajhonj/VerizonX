package main

import (
	"strings"
	"testing"
	"time"

	"veritonfi/internal/config"
	"veritonfi/internal/models"
)

func TestAdminDashboard(t *testing.T) {
	f := setup(t)
	login := f.expect(200, "GET", "/admin", "", false).Body.String()
	if !strings.Contains(login, "action=\"/admin/login\"") || strings.Contains(login, "kpiToday") {
		t.Fatal("expected only the login page")
	}
	if !strings.Contains(f.expect(200, "GET", "/admin", "", true).Body.String(), "kpiToday") {
		t.Fatal("missing dashboard")
	}
	path := "/api/admin/sales?daily=1"
	f.expect(401, "GET", path, "", false)
	today := time.Now().Format(time.DateOnly)
	sales := func() (float64, float64) {
		summary := decode(t, f.expect(200, "GET", path, "", true))
		daily, ok := summary["daily"].([]any)
		if !ok || len(daily) != 30 {
			t.Fatal("expected 30 days")
		}
		last := daily[29].(map[string]any)
		coins, vouchers := last["coins"].(float64), last["vouchers"].(float64)
		if last["date"] != today || coins+vouchers != summary["today_php"] {
			t.Fatal("daily and overview totals differ")
		}
		return coins, vouchers
	}
	coins, vouchers := sales()
	check(t, config.DB.Create(&models.TblInsertCoins{TransDate: today, CoinAmt: 7}).Error)
	check(t, config.DB.Create(&models.TblVouchers{TransDate: today, Amount: 12, Status: 0, VCode: "UNUSEDTEST"}).Error)
	check(t, config.DB.Create(&models.TblVouchers{TransDate: today, Amount: 3.5, Status: 1, VCode: "USEDTEST"}).Error)
	c, v := sales()
	if c-coins != 7 || v-vouchers != 3.5 {
		t.Fatal("incorrect sales breakdown")
	}
}
