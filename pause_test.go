package main

import (
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	"veritonfi/internal/config"
	"veritonfi/internal/services"
)

func TestPausedTopUpsAndOperatorPolicy(t *testing.T) {
	f := setup(t)
	f.expect(409, "POST", "/api/portal-user/pause", "", false)
	check(t, services.AddSessionTime(mac, "10.0.0.20", 1, 1, 15))
	f.expect(200, "POST", "/api/portal-user/pause", "", false)
	f.expect(409, "POST", "/api/portal-user/pause", "", false)
	saved := f.session().Remaining
	check(t, services.Tick(nil, 0, time.Now().Add(time.Minute)))
	if f.session().Remaining != saved {
		t.Fatal("pause charged time")
	}
	r := httptest.NewRequest("POST", "/api/portal-user/resume", nil)
	r.RemoteAddr = "10.0.0.21:80"
	if w := f.do(r, false); w.Code != 409 {
		t.Fatal("different device resumed session", w.Code)
	}

	f.expect(200, "POST", "/api/coinslot/start", "", false)
	check(t, services.CoinMgr.Sample(true, time.Now()))
	f.expect(200, "POST", "/api/coinslot/stop", "", false)
	if s := f.session(); s.Status != 1 || s.Remaining != saved+900 {
		t.Fatal("coin top-up", s)
	}
	v := f.expect(200, "POST", "/api/coinslot/voucher-generate", `{"minutes":42,"amount":2.5}`, true)
	code := decode(t, v)["vcode"].(string)
	f.expect(200, "POST", "/api/portal-user/voucher/redeem", "voucher="+code, false)
	s := f.session()
	if s.Status != 1 || s.Remaining != saved+(15+42)*60 {
		t.Fatal("voucher top-up", s)
	}
	f.expect(200, "POST", "/api/admin/preferences", `{"section":"portal","allowPause":false,"showRates":true,"enterVoucher":true}`, true)
	user := decode(t, f.expect(200, "GET", "/api/portal-user/auth", "", false))["data"].(obj)
	if user["allowPause"] != false || user["paused"] != true || user["connected"] != false {
		t.Fatal(user)
	}
	f.expect(200, "POST", "/api/portal-user/resume", "", false)
	f.expect(409, "POST", "/api/portal-user/resume", "", false)
	f.expect(403, "POST", "/api/portal-user/pause", "", false)
	for _, action := range []string{"pause", "resume"} {
		f.expect(200, "POST", "/api/admin/session", fmt.Sprintf(`{"id":%d,"mac":"%s","action":"%s"}`, s.ID, mac, action), true)
	}
}

func TestExpiredCreditAndOfflineReader(t *testing.T) {
	f := setup(t)
	config.Cfg.SerialPort = "/dev/ttyUSB0"
	f.expect(503, "POST", "/api/coinslot/start", "", false)
	user := decode(t, f.expect(200, "GET", "/api/portal-user/auth", "", false))["data"].(obj)
	if user["readerReady"] != false || services.CoinMgr.Snapshot(mac).Active {
		t.Fatal("unavailable slot armed")
	}
	check(t, services.AddSessionTime(mac, "10.0.0.20", 0, 0, 1))
	check(t, services.Tick(nil, 0, time.Now().Add(time.Minute)))
	f.expect(409, "POST", "/api/portal-user/resume", "", false)
	check(t, services.AddSessionTime(mac, "10.0.0.20", 0, 0, 5))
	if s := f.session(); s.Status != 0 || s.Remaining != 300 {
		t.Fatal("fresh credit after expiry", s)
	}
}
