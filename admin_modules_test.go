package main

import (
	"fmt"
	"testing"
	"veritonfi/internal/config"
)

func TestNoChatEndpoints(t *testing.T) {
	f := setup(t)
	for _, url := range []string{"/api/portal-chat/enabled", "/api/portal-chat/messages", "/api/admin/chat"} {
		f.expect(404, "GET", url, "", true)
	}
}

func TestModuleAPI(t *testing.T) {
	f := setup(t)
	for _, p := range []string{"preferences", "records", "monitor", "live", "speed-probe", "session"} {
		method := "GET"
		if p == "session" {
			method = "POST"
		}
		f.expect(401, method, "/api/admin/"+p, "", false)
	}
	for _, key := range []string{"users", "vouchers", "coins", "logs"} {
		result := decode(t, f.expect(200, "GET", "/api/admin/records?module="+key, "", true))
		for _, field := range result["columns"].([]any) {
			if field == "password" {
				t.Fatal(key)
			}
		}
	}
	f.expect(404, "GET", "/api/admin/records?module=tbl_settings", "", true)
	f.expect(405, "DELETE", "/api/admin/records?module=users&id=1", "", true)
	for _, key := range []string{"plans", "pppoe", "subscribers", "phone-rates", "pc-rates", "prizes", "payments", "slots", "bills", "pcs", "phones", "eload", "requests", "groups", "accounts"} {
		f.expect(404, "GET", "/api/admin/records?module="+key, "", true)
	}
	f.expect(405, "POST", "/api/admin/records?module=vouchers", "{}", true)
	f.expect(404, "GET", "/api/admin/catalog", "", true)
	f.expect(400, "POST", "/api/admin/preferences", `{"section":"slot","window":0}`, true)
	f.expect(200, "POST", "/api/admin/preferences", `{"section":"portal","enterVoucher":false,"showRates":false}`, true)
	s := decode(t, f.expect(200, "GET", "/api/portal-settings", "", false))["data"].(map[string]any)
	if s["viewRates"] != "Disable" || s["enterVoucherCode"] != "Disable" {
		t.Fatal("settings not applied")
	}
	f.expect(400, "POST", "/api/admin/preferences", `{"section":"schedule","timezone":"UTC","week":"8","hours":"*","months":"*","days":"*"}`, true)
	f.expect(200, "GET", "/api/admin/monitor", "", true)
	report := decode(t, f.expect(200, "GET", "/api/admin/sales?daily=1", "", true))
	for key, count := range map[string]int{"daily": 30, "weeks": 8, "months": 12} {
		if len(report[key].([]any)) != count {
			t.Fatalf("missing %s sales buckets", key)
		}
	}
	f.expect(200, "GET", "/api/admin/speed-probe", "", true)
	check(t, config.DB.Exec("INSERT INTO tbl_pausedsessions (transdate,transtime,unixtime,ip,mac,remaining,status) VALUES ('2026-01-01','00:00:00',0,'10.0.0.20','02:00:00:00:cc:dd',3600,0)").Error)
	var id int
	check(t, config.DB.Raw("SELECT max(id) FROM tbl_pausedsessions").Scan(&id).Error)
	for _, action := range []string{"pause", "resume"} {
		f.expect(200, "POST", "/api/admin/session", fmt.Sprintf(`{"id":%d,"mac":"02:00:00:00:cc:dd","action":"%s"}`, id, action), true)
	}
}
