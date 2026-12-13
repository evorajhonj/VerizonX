package main

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"veritonfi/internal/config"
)

func TestRenderedPisoPages(t *testing.T) {
	f := setup(t)
	check(t, config.DB.Exec("UPDATE tbl_settings SET title=?, portalannouncement=?, viewrates='Enable', entervoucher=1", "Cafe & Co", "<script>demo()</script>").Error)
	for _, url := range []string{"/", "/index.html"} {
		res := f.expect(200, "GET", url, "", false)
		page := res.Body.String()
		for _, removed := range []string{"#peso", "btnFreeTime", "freeHelp", "quickChat", "chatForm", "href=\"/admin\"", "<details"} {
			if strings.Contains(page, removed) {
				t.Fatal("Unexpected customer control:", removed)
			}
		}
		if !strings.Contains(page, `id="clientIp"`) || !strings.Contains(page, `id="clientMac"`) {
			t.Fatal("Device details must always be rendered")
		}
		if !strings.Contains(page, `<table id="ratesGrid"`) || strings.Contains(page, "<script>demo()") || !strings.Contains(page, "Cafe &amp; Co") || !strings.Contains(page, "&lt;script&gt;") || !strings.Contains(page, "10.0.0.20") || !strings.Contains(page, "class=\"duration\"") {
			t.Fatal("Expected escaped portal settings, live rates and the client IP")
		}
	}
	f.expect(404, "GET", "/templates.go", "", false)
	f.expect(401, "GET", "/admin/modules.js", "", false)
	f.expect(401, "GET", "/admin/monitor.js", "", false)
	f.expect(200, "GET", "/assets/Inter-Bold.woff2", "", false)
	for _, url := range []string{"/assets/lagoon.svg", "/assets/palms.svg"} {
		asset := f.expect(200, "GET", url, "", false)
		if !strings.HasPrefix(asset.Header().Get("Content-Type"), "image/svg+xml") {
			t.Fatalf("Wrong type for %s", url)
		}
	}
	for _, url := range []string{"/admin", "/admin/", "/admin/index.html"} {
		res := f.expect(200, "GET", url, "", true)
		page := res.Body.String()
		if !strings.Contains(page, "id=\"kpiToday\">₱") || !strings.Contains(page, "id=\"initialSales\"") || !strings.Contains(res.Header().Get("Cache-Control"), "no-store") {
			t.Fatal("Missing authenticated sales view")
		}
		for _, term := range []string{"support chat", "free time", "openwrt", "pppoe", "eloading", "phone rental", "epayments", "desktop rates", "spinwheel", "centralized server", "remote monitoring"} {
			if strings.Contains(strings.ToLower(page), term) {
				t.Fatal("Unexpected menu:", term)
			}
		}
	}
	f.expect(200, "POST", "/api/admin/preferences", `{"section":"portal","enterVoucher":false,"showRates":false}`, true)
	page := f.expect(200, "GET", "/", "", false).Body.String()
	if !strings.Contains(page, "id=\"voucherCard\" hidden") || strings.Contains(page, "class=\"duration\"") {
		t.Fatal("Portal settings not applied on server")
	}
	f.expect(403, "POST", "/api/voucher", "code=DEMO", false)
	f.expect(403, "POST", "/api/portal-user/voucher/redeem", "code=DEMO", false)
	settings := decode(t, f.expect(200, "GET", "/api/portal-settings", "", false))
	for _, key := range []string{"serial_mode", "serial_ports", "traffic_shaping"} {
		if _, ok := settings[key]; ok {
			t.Fatal("Unexpected public setting", key)
		}
	}
}

func TestAdminLiveSample(t *testing.T) {
	f := setup(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	r := httptest.NewRequest("GET", "/api/admin/live?sales=1", nil).WithContext(ctx)
	r.AddCookie(f.cookie)
	rec := httptest.NewRecorder()
	w := &stopOnFlush{rec, cancel}
	timer := time.AfterFunc(4*time.Second, cancel)
	defer timer.Stop()
	f.h.ServeHTTP(w, r)
	if rec.Code != 200 || rec.Header().Get("Content-Type") != "text/event-stream" || !strings.HasPrefix(rec.Body.String(), "event: monitor\ndata: ") {
		t.Fatal("No monitor sample")
	}
	var sample map[string]any
	check(t, json.Unmarshal([]byte(strings.TrimSpace(strings.TrimPrefix(rec.Body.String(), "event: monitor\ndata: "))), &sample))
	if sample["platform"] != nil || sample["interfaces"] == nil || sample["cores"] == nil {
		t.Fatal("Invalid resource payload")
	}
}

type stopOnFlush struct {
	*httptest.ResponseRecorder
	stop context.CancelFunc
}

func (w *stopOnFlush) Flush() {
	w.ResponseRecorder.Flush()
	w.stop()
}

func TestASCIIConsole(t *testing.T) {
	for _, name := range []string{"openwrt_overlay/etc/banner", "openwrt_overlay/usr/bin/veritonfi-console"} {
		raw, err := os.ReadFile(name)
		check(t, err)
		for _, v := range raw {
			if v > 127 {
				t.Fatal("Non-ASCII character:", name)
			}
		}
		if strings.Contains(string(raw), "====") {
			t.Fatal("Unexpected separator:", name)
		}
	}
}

func TestFirmwareFirstBoot(t *testing.T) {
	db, err := config.OpenDatabase(filepath.Join(t.TempDir(), "clean.db"), schema)
	check(t, err)
	pool, err := db.DB()
	check(t, err)
	defer pool.Close()
	var n int64
	check(t, db.Raw("SELECT count(*) FROM tbl_settings WHERE title='VerizonX' AND mainvendo=1 AND insertcoin='1' AND entervoucher=1").Scan(&n).Error)
	if n != 1 {
		t.Fatal("Missing first-boot settings")
	}
	check(t, db.Raw("SELECT count(*) FROM tbl_rates WHERE amount>0 AND time>0").Scan(&n).Error)
	if n != 3 {
		t.Fatal("Missing Piso WiFi rates")
	}
	for _, table := range []string{"tbl_vouchers", "tbl_users", "tbl_pausedsessions", "tbl_insertcoins"} {
		check(t, db.Table(table).Count(&n).Error)
		if n != 0 {
			t.Fatal("Unexpected initial data", table)
		}
	}
}
