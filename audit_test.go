package main

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"veritonfi/internal/admin"
	"veritonfi/internal/config"
	"veritonfi/internal/handlers"
	"veritonfi/internal/models"
	"veritonfi/internal/routes"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
)

const mac = "02:00:00:00:00:01"
const other = "02:00:00:00:00:02"

type fixture struct {
	t      *testing.T
	h      http.Handler
	cookie *http.Cookie
}

func check(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func setup(t *testing.T) *fixture {
	t.Helper()
	p := filepath.Join(t.TempDir(), "copy.db")
	account, err := admin.FromEnv("admin", "testonly")
	check(t, err)
	config.Cfg = config.AppConfig{Admin: account, DBSource: p, ServerPort: "100"}
	db, err := config.OpenDatabase(p, schema)
	check(t, err)
	config.DB = db
	pool, err := db.DB()
	check(t, err)
	old := ubus.ResolveMAC
	ubus.ResolveMAC = func(ip string) string {
		switch ip {
		case "10.0.0.20":
			return mac
		case "10.0.0.21":
			return other
		}
		return ""
	}
	services.ResetAfterRestoreLocked()
	t.Cleanup(func() { ubus.ResolveMAC = old; check(t, pool.Close()); config.DB = nil })
	f := &fixture{t: t, h: routes.NewRouter()}
	res := f.request("POST", "/admin/login", "username=admin&password=testonly", false)
	if res.Code != 303 {
		t.Fatal(res.Code, res.Body)
	}
	f.cookie = res.Result().Cookies()[0]
	return f
}

func (f *fixture) do(r *http.Request, admin bool) *httptest.ResponseRecorder {
	if r.RemoteAddr == "192.0.2.1:1234" {
		r.RemoteAddr = "10.0.0.20:80"
	}
	if admin {
		r.AddCookie(f.cookie)
	}
	w := httptest.NewRecorder()
	f.h.ServeHTTP(w, r)
	return w
}
func (f *fixture) request(method, path, body string, admin bool) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	if strings.HasPrefix(body, "{") || strings.HasPrefix(body, "[") {
		r.Header.Set("Content-Type", "application/json")
	} else {
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	return f.do(r, admin)
}
func (f *fixture) expect(code int, method, path, body string, admin bool) *httptest.ResponseRecorder {
	f.t.Helper()
	w := f.request(method, path, body, admin)
	if w.Code != code {
		f.t.Fatalf("%s %s: %d want %d: %.250s", method, path, w.Code, code, w.Body.String())
	}
	return w
}

type obj = map[string]any

func decode(t *testing.T, w *httptest.ResponseRecorder) obj {
	t.Helper()
	var d obj
	check(t, json.Unmarshal(w.Body.Bytes(), &d))
	return d
}
func (f *fixture) restore(data []byte) *httptest.ResponseRecorder {
	var b bytes.Buffer
	m := multipart.NewWriter(&b)
	file, err := m.CreateFormFile("backup", "copy.db")
	check(f.t, err)
	_, err = file.Write(data)
	check(f.t, err)
	check(f.t, m.Close())
	r := httptest.NewRequest("POST", "/api/admin/restore", &b)
	r.Header.Set("Content-Type", m.FormDataContentType())
	return f.do(r, true)
}

func TestSchema(t *testing.T) {
	setup(t)
	db, err := config.OpenDatabase(filepath.Join(t.TempDir(), "schema.db"), schema)
	check(t, err)
	pool, err := db.DB()
	check(t, err)
	defer pool.Close()
	var names []string
	check(t, config.DB.Raw("SELECT name FROM sqlite_master WHERE type='table'").Scan(&names).Error)
	if len(names) != 14 {
		t.Fatal("unexpected VerizonX tables", names)
	}
	for _, name := range names {
		q := "SELECT name,type FROM pragma_table_info(?) ORDER BY cid"
		var a, b []struct{ Name, Type string }
		check(t, db.Raw(q, name).Scan(&a).Error)
		check(t, config.DB.Raw(q, name).Scan(&b).Error)
		if len(a) == 0 || len(a) != len(b) {
			t.Fatalf("%s: columns %d != %d", name, len(a), len(b))
		}
		for i := range a {
			if a[i] != b[i] {
				t.Errorf("%s: column %d %v != %v", name, i, a[i], b[i])
			}
		}
	}
	var mode string
	var timeout int
	check(t, config.DB.Raw("PRAGMA journal_mode").Scan(&mode).Error)
	check(t, config.DB.Raw("PRAGMA busy_timeout").Scan(&timeout).Error)
	if mode != "wal" || timeout < 5000 {
		t.Fatal(mode, timeout)
	}
}

func TestPatchSnapshot(t *testing.T) {
	f := setup(t)
	snapshot := filepath.Join(t.TempDir(), "snapshot.db")
	if config.CheckSnapshot(snapshot) == nil {
		t.Fatal("missing snapshot accepted")
	}
	f.expect(200, "POST", "/api/coinslot/start", "", false)
	f.expect(409, "GET", "/api/admin/backup", "", true)
	f.expect(200, "POST", "/api/coinslot/stop", "", false)
	data := f.expect(200, "GET", "/api/admin/backup", "", true).Body.Bytes()
	check(t, os.WriteFile(snapshot, data, 0600))
	check(t, config.CheckSnapshot(snapshot))
	if !strings.Contains(f.expect(200, "GET", "/admin", "", true).Body.String(), config.Version) {
		t.Fatal("missing application version")
	}
}

func TestFinishDuringCoinBurst(t *testing.T) {
	f := setup(t)
	f.expect(200, "POST", "/api/coinslot/start", "", false)
	now := time.Now()
	check(t, services.CoinMgr.Sample(true, now))
	done := make(chan error, 1)
	go func() { done <- services.CoinMgr.Stop(mac, false) }()
	time.Sleep(60 * time.Millisecond)
	for i := 1; i < 5; i++ {
		check(t, services.CoinMgr.Sample(true, now.Add(time.Duration(i)*80*time.Millisecond)))
	}
	if <-done == nil {
		t.Fatal("accepted a partial coin")
	}
	check(t, services.CoinMgr.Sample(false, now.Add(time.Second)))
	check(t, services.CoinMgr.Stop(mac, true))
	if f.session().Remaining != 3600 {
		t.Fatal("expected one five-pulse credit")
	}
}

func TestRestore(t *testing.T) {
	f := setup(t)
	check(t, services.AddSessionTime(mac, "10.0.0.20", 1, 1, 15))
	before := config.DB
	data := f.expect(200, "GET", "/api/admin/backup", "", true).Body.Bytes()
	if !bytes.HasPrefix(data, []byte("SQLite format 3")) {
		t.Fatal("invalid backup")
	}
	check(t, services.AddSessionTime(mac, "10.0.0.20", 0, 0, 30))
	if w := f.restore(append([]byte("SQLite format 3\x00"), make([]byte, 1000)...)); w.Code != 400 {
		t.Fatal(w.Code)
	}
	if f.session().Remaining != 2700 {
		t.Fatal("failed restore changed balance")
	}
	var wg sync.WaitGroup
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 10; j++ {
				if w := f.request("GET", "/api/portal-user/auth", "", false); w.Code != 200 {
					t.Error(w.Body)
				}
				if err := services.Tick(nil, 0, time.Now().Add(5*time.Second)); err != nil {
					t.Error(err)
				}
			}
		}()
	}
	w := f.restore(data)
	wg.Wait()
	if w.Code != 200 || config.DB != before {
		t.Fatal(w.Code, w.Body)
	}
	if v := f.session().Remaining; v > 900 || v < 750 {
		t.Fatal(v)
	}
	if w = f.restore(data); w.Code != 200 || f.session().Remaining != 900 {
		t.Fatal(w.Code, w.Body)
	}
}

func (f *fixture) session() models.TblPausedSessions {
	var s models.TblPausedSessions
	check(f.t, config.DB.Where("mac=?", mac).First(&s).Error)
	return s
}

func TestVoucherAtomicity(t *testing.T) {
	f := setup(t)
	gen := func() string {
		w := f.expect(200, "POST", "/api/coinslot/voucher-generate", `{"minutes":42,"amount":2.5}`, true)
		return decode(t, w)["vcode"].(string)
	}
	code := gen()
	path := "/api/portal-user/voucher/redeem?mac=" + other
	check(t, config.DB.Exec("CREATE TRIGGER fail_credit BEFORE INSERT ON tbl_pausedsessions BEGIN SELECT RAISE(ABORT,'credit failed'); END").Error)
	f.expect(500, "POST", path, "voucher="+code, false)
	check(t, config.DB.Exec("DROP TRIGGER fail_credit").Error)
	f.once(path, "voucher="+strings.ToLower(code), 400)
	if s := f.session(); s.Remaining != 42*60 || s.Status != 0 {
		t.Fatal(s)
	}
	f.expect(303, "POST", "/api/voucher", "code="+gen(), false)
	if f.session().Remaining != 84*60 {
		t.Fatal("second redemption")
	}
	f.expect(200, "POST", "/admin/voucher", "minutes=30", true)
	f.expect(400, "POST", "/api/coinslot/voucher-generate", `{"minutes":-1}`, true)
	f.expect(200, "GET", "/api/admin/sales", "", true)
}

func (f *fixture) once(path, form string, conflict int) {
	const n = 12
	result := make(chan int, n)
	for i := 0; i < n; i++ {
		go func() { result <- f.request("POST", path, form, false).Code }()
	}
	count := 0
	for i := 0; i < n; i++ {
		switch code := <-result; code {
		case 200:
			count++
		case conflict:
		default:
			f.t.Errorf("unexpected response %d", code)
		}
	}
	if count != 1 {
		f.t.Fatalf("%d successes", count)
	}
}

func TestTime(t *testing.T) {
	f := setup(t)
	for _, p := range []string{"/portal-settings", "/api/portal-settings", "/api/portal-user/auth", "/rates", "/datarates", "/api/portal-user/network", "/api/portal-user/device-id", "/api/portal-user/voucherlist"} {
		d := decode(t, f.expect(200, "GET", p, "", false))
		if d["status"] != "success" {
			t.Fatal(p, d)
		}
	}
	voucher := f.expect(200, "POST", "/api/coinslot/voucher-generate", `{"minutes":30,"amount":2}`, true)
	f.once("/api/portal-user/voucher/redeem", "voucher="+decode(t, voucher)["vcode"].(string), 400)
	if f.session().Remaining != 1800 {
		t.Fatal(f.session())
	}
	f.expect(200, "POST", "/api/portal-user/pause", "", false)
	check(t, services.Tick(nil, 0, time.Now().Add(5*time.Second)))
	if f.session().Remaining != 1800 {
		t.Fatal("paused clock ran")
	}
	f.expect(200, "POST", "/api/portal-user/resume", "", false)
	check(t, services.Tick(map[string]bool{}, 5, time.Now().Add(5*time.Second)))
	if s := f.session(); s.Remaining != 1795 || s.Status != 1 {
		t.Fatal(s)
	}
	f.expect(200, "POST", "/api/resume", "", false)
	f.expect(200, "GET", "/connecttest.txt", "", false)
	f.expect(204, "GET", "/generate_204", "", false)
	f.expect(200, "POST", "/api/pause", "", false)
	f.expect(302, "GET", "/generate_204", "", false)
}

func TestEmptyTurnCooldown(t *testing.T) {
	f := setup(t)
	f.expect(200, "POST", "/api/coinslot/start", "", false)
	f.expect(200, "POST", "/api/insert", "", false)
	if s := services.CoinMgr.Snapshot(mac); s.Duration != 15 || s.RetrySeconds != 0 {
		t.Fatal(s)
	}
	f.expect(200, "POST", "/api/coinslot/reset", "", false)
	for i := 0; i < 2; i++ {
		f.expect(200, "POST", "/api/insert", "", false)
		f.expect(200, "POST", "/api/coinslot/stop", "", false)
	}
	w := f.expect(429, "POST", "/api/insert", "", false)
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("missing retry delay")
	}
	f.expect(429, "POST", "/api/coinslot/start", "", false)
	check(t, services.CoinMgr.ArmSlot(other, "10.0.0.21"))
	check(t, services.CoinMgr.Sample(true, time.Now()))
	if s := services.CoinMgr.Snapshot(other); s.Duration != 60 || s.RetrySeconds != 0 {
		t.Fatal(s)
	}
	check(t, services.CoinMgr.Stop(other, true))
	check(t, services.CoinMgr.ArmSlot(other, "10.0.0.21"))
	if s := services.CoinMgr.Snapshot(mac); s.RetrySeconds <= 0 || s.BusySeconds <= 0 {
		t.Fatal(s)
	}
}

func TestPowerAndActivityLog(t *testing.T) {
	f := setup(t)
	if config.Cfg.PersistNetwork {
		t.Fatal("expected simulation mode")
	}
	f.expect(200, "POST", "/api/coinslot/start", "", false)
	f.expect(409, "POST", "/api/system-reboot", "", true)
	f.expect(200, "POST", "/api/coinslot/stop", "", false)
	for _, action := range []string{"reboot", "shutdown"} {
		f.expect(503, "POST", "/api/system-"+action, "", true)
	}
	logs := f.expect(200, "GET", "/api/admin/records?module=logs", "", true).Body.String()
	for _, msg := range []string{"Admin signed in", "Power command failed: reboot", "Power command failed: shutdown"} {
		if !strings.Contains(logs, msg) {
			t.Fatal(msg)
		}
	}
	if strings.Contains(logs, "testonly") {
		t.Fatal("secret in log")
	}
}

func TestSlotPolicyBackupCompatibility(t *testing.T) {
	f := setup(t)
	backup := f.expect(200, "GET", "/api/admin/backup", "", true).Body.Bytes()
	path := filepath.Join(t.TempDir(), "old.db")
	check(t, os.WriteFile(path, backup, 0600))
	db, err := config.OpenDatabase(path, schema)
	check(t, err)
	check(t, db.Exec("DROP TABLE tbl_slot_policy").Error)
	pool, err := db.DB()
	check(t, err)
	check(t, pool.Close())
	old, err := os.ReadFile(path)
	check(t, err)
	f.expect(200, "POST", "/api/admin/preferences", `{"section":"slot","main":true,"insert":true,"window":60,"attempts":7}`, true)
	for _, tc := range []struct {
		data []byte
		want int
	}{{old, 7}, {backup, 3}} {
		if w := f.restore(tc.data); w.Code != 200 {
			t.Fatal(w.Body)
		}
		p, err := config.ReadSlotPolicy(config.DB)
		check(t, err)
		if p.Limit != tc.want {
			t.Fatal(p)
		}
	}
}

func TestCoinPolicy(t *testing.T) {
	f := setup(t)
	f.expect(400, "POST", "/api/admin/preferences", `{"section":"slot","main":true,"insert":true,"window":90,"attempts":0}`, true)
	f.expect(200, "POST", "/api/admin/preferences", `{"section":"slot","main":true,"insert":true,"window":90,"attempts":2,"first":12,"poll":3,"cooldown":2}`, true)
	for i := 0; i < 4; i++ {
		f.expect(200, "POST", "/api/coinslot/start", "", false)
		if s := services.CoinMgr.Snapshot(mac); s.Duration != 12 || s.PollSeconds != 3 {
			t.Fatal(s)
		}
		if i == 1 {
			check(t, services.CoinMgr.Sample(true, time.Now()))
			if services.CoinMgr.Snapshot(mac).Duration != 90 {
				t.Fatal("paid window")
			}
		}
		f.expect(200, "POST", "/api/coinslot/stop", "", false)
	}
	if s := services.CoinMgr.Snapshot(mac); s.RetrySeconds < 119 || s.RetrySeconds > 120 {
		t.Fatal(s)
	}
}

func TestCoin(t *testing.T) {
	f := setup(t)
	for n, want := range map[int]int{1: 15, 2: 30, 5: 60, 10: 180, 0: 0} {
		if a, m := services.LookupRate(n); a != n || m != want {
			t.Fatal(n, a, m)
		}
	}
	f.expect(200, "POST", "/api/coinslot/start", "", false)
	for _, p := range []string{"start", "stop", "reset"} {
		r := httptest.NewRequest("POST", "/api/coinslot/"+p, nil)
		r.RemoteAddr = "10.0.0.21:89"
		if f.do(r, false).Code != 409 {
			t.Fatal(p)
		}
	}
	now := time.Now()
	for i := 0; i < 5; i++ {
		check(t, services.CoinMgr.Sample(true, now.Add(time.Duration(i)*80*time.Millisecond)))
	}
	check(t, services.CoinMgr.Sample(false, now.Add(time.Second)))
	d := decode(t, f.expect(200, "GET", "/api/coinslot/count", "", false))["data"].(obj)
	if d["total_peso"] != float64(5) || d["equiv_minutes"] != float64(60) {
		t.Fatal(d)
	}
	if services.CoinMgr.Snapshot(other).Amount != 0 {
		t.Fatal("other device saw coins")
	}
	peer := func() obj {
		r := httptest.NewRequest("GET", "/api/portal-user/auth", nil)
		r.RemoteAddr = "10.0.0.21:89"
		return decode(t, f.do(r, false))["data"].(obj)
	}
	if p := peer(); p["slotBusySeconds"].(float64) <= 0 || p["totalPeso"] != float64(0) || p["equivMinutes"] != float64(0) {
		t.Fatal("expected busy slot without owner payments", p)
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { r.RemoteAddr = "10.0.0.20:89"; f.h.ServeHTTP(w, r) }))
	defer server.Close()
	for p, event := range map[string]string{"portal": "status", "coinslot": "init"} {
		client := http.Client{Timeout: 3 * time.Second}
		res, err := client.Get(server.URL + "/api/sse/" + p)
		check(t, err)
		buf := make([]byte, 48)
		_, err = io.ReadFull(res.Body, buf)
		res.Body.Close()
		check(t, err)
		if !strings.HasPrefix(string(buf), "event: "+event+"\ndata: {") {
			t.Fatal(string(buf))
		}
	}
	f.expect(200, "POST", "/api/coinslot/session-generate?type=time", "", false)
	if peer()["slotBusySeconds"] != float64(0) {
		t.Fatal("slot still busy after payment")
	}
	f.expect(409, "POST", "/api/coinslot/session-generate?type=time", "", false)
	f.expect(200, "POST", "/api/coinslot/reset", "", false)
	if s := f.session(); s.Remaining != 3600 || s.Status != 0 {
		t.Fatal(s)
	}
	f.expect(200, "POST", "/api/insert", "", false)
	check(t, services.CoinMgr.Sample(true, time.Now()))
	f.expect(200, "POST", "/api/coinslot/stop", "", false)
	if f.session().Remaining != 4500 {
		t.Fatal("pending credit lost")
	}
}

func TestAuthAndMethods(t *testing.T) {
	f := setup(t)
	for _, p := range []string{"/api/admin/rates", "/api/admin/walled-garden", "/api/admin/blocked-sites", "/api/admin/mac-control", "/api/admin/port-priority", "/api/admin/backup", "/api/admin/sales"} {
		f.expect(401, "GET", p, "", false)
		f.expect(405, "PUT", p, "", true)
	}
	for _, p := range []string{"/api/admin/rates", "/api/admin/walled-garden", "/api/admin/blocked-sites", "/api/admin/mac-control", "/api/admin/port-priority", "/api/admin/sqm", "/api/admin/restore", "/admin/voucher", "/api/system-reboot", "/api/system-shutdown", "/api/coinslot/voucher-generate"} {
		f.expect(401, "POST", p, "{}", false)
		f.expect(405, "PATCH", p, "{}", true)
	}
	for _, p := range []string{"/api/coinslot/start", "/api/coinslot/reset", "/api/coinslot/stop", "/api/coinslot/session-generate", "/api/coinslot/voucher-generate", "/api/insert", "/api/pause", "/api/resume", "/api/voucher", "/api/portal-user/pause", "/api/portal-user/resume", "/api/portal-user/voucher/redeem", "/admin/login", "/admin/voucher", "/api/admin/sqm", "/api/admin/restore", "/api/system-shutdown", "/api/system-reboot"} {
		f.expect(405, "GET", p, "", true)
	}
	for _, p := range []string{"/api/portal-settings", "/api/portal-user/auth", "/api/portal-user/network", "/api/portal-user/device-id", "/api/portal-user/voucherlist", "/api/coinslot/count", "/api/sse/portal", "/api/sse/coinslot", "/api/admin/backup", "/api/admin/sales"} {
		f.expect(405, "POST", p, "", true)
	}
	f.expect(401, "POST", "/admin/login?password=testonly", "", false)
	f.expect(401, "POST", "/admin/login", "password=admin123", false)
	r := httptest.NewRequest("POST", "/api/coinslot/voucher-generate", nil)
	r.Header.Set("Origin", "https://elsewhere.example")
	if f.do(r, true).Code != 403 {
		t.Fatal("cross-origin mutation")
	}
	r = httptest.NewRequest("POST", "/api/portal-user/voucher/redeem?mac="+mac, nil)
	r.RemoteAddr = "10.0.0.22:1234"
	r.Header.Set("X-Forwarded-For", "10.0.0.20")
	if f.do(r, false).Code != 400 {
		t.Fatal("trusted caller identity")
	}
	f.expect(200, "GET", "/admin", "", true)
	r = httptest.NewRequest("GET", "/", nil)
	r.RemoteAddr = "10.0.0.20:80"
	fallback := httptest.NewRecorder()
	handlers.PortalPage(fallback, r)
	if fallback.Code != 200 {
		t.Fatal(fallback.Body)
	}
	f.expect(200, "GET", "/", "", false)
	f.expect(200, "GET", "/js/portal.js", "", false)
	f.expect(200, "GET", "/css/portal.css", "", false)
	f.expect(404, "GET", "/js/", "", false)
	f.expect(404, "GET", "/.default/index.html", "", false)
	f.expect(401, "GET", "/admin/index.html", "", false)
	f.expect(401, "GET", "/admin/admin.js", "", false)
	f.expect(200, "GET", "/admin/admin.js", "", true)
	f.expect(404, "GET", "/%2e%2e/VerizonX.db", "", false)
}

func TestAdminRules(t *testing.T) {
	f := setup(t)
	for _, key := range []string{"rates", "mac-control", "walled-garden", "blocked-sites", "port-priority", "sales"} {
		f.expect(200, "GET", "/api/admin/"+key, "", true)
	}
	for _, req := range []string{`{"pulses":8,"amount":8,"minutes":85}`, `{"pulses":8,"amount":8,"minutes":93}`} {
		f.expect(200, "POST", "/api/admin/rates", req, true)
	}
	if a, m := services.LookupRate(8); a != 8 || m != 93 {
		t.Fatal(a, m)
	}
	p := "/api/admin/mac-control"
	f.expect(400, "POST", p, `{"mac":"zz:zz:zz:zz:zz:zz","function":1}`, true)
	f.expect(400, "POST", p, `{"mac":"02:00:00:00:00:01","function":3}`, true)
	for _, req := range []string{`{"mac":"02:00:00:00:00:01","function":0}`, `{"mac":"02:00:00:00:00:01","function":1,"upload":20}`, `{"mac":"02:00:00:00:00:01","function":2}`} {
		f.expect(200, "POST", p, req, true)
		if strings.Contains(req, `"function":0`) {
			f.expect(403, "POST", "/api/portal-user/voucher/redeem", "voucher=BLOCKED", false)
			f.expect(403, "POST", "/api/insert", "", false)
		}
	}
	if d := decode(t, f.expect(200, "GET", "/api/portal-user/auth", "", false))["data"].(obj); d["is_allowed_mac"] != true || d["connected"] != true {
		t.Fatal(d)
	}
	f.expect(200, "DELETE", p+"?mac="+mac, "", true)
	if d := decode(t, f.expect(200, "GET", p, "", true)); len(d["mac_rules"].([]any)) != 0 {
		t.Fatal(d)
	}
	for typ, key := range map[string]string{"walled-garden": "website", "blocked-sites": "sitename"} {
		p = "/api/admin/" + typ
		f.expect(400, "POST", p, `{"`+key+`":"foo\naddress=/bar/1"}`, true)
		f.expect(200, "POST", p, `{"`+key+`":"example.org","ports":"80,443"}`, true)
		f.expect(200, "DELETE", p+"?"+key+"=example.org", "", true)
	}
	f.expect(400, "POST", "/api/admin/port-priority", `[{"ports":"65536","protocol":"TCP","priority":"High"}]`, true)
	f.expect(400, "POST", "/api/admin/sqm", `{"bandwidth_kbps":99999999}`, true)
}

func TestConcurrentCreditsAndExpiry(t *testing.T) {
	f := setup(t)
	const n = 25
	errs := make(chan error, n)
	for i := 0; i < n; i++ {
		go func() { errs <- services.AddSessionTime(mac, "10.0.0.20", 1, 1, 1) }()
	}
	for i := 0; i < n; i++ {
		check(t, <-errs)
	}
	if f.session().Remaining != 60*n {
		t.Fatal(f.session())
	}
	var count int64
	check(t, config.DB.Model(&models.TblInsertCoins{}).Where("mac=?", mac).Count(&count).Error)
	if count != n {
		t.Fatal(count)
	}
	check(t, config.DB.Model(&models.TblPausedSessions{}).Where("mac=?", mac).Update("remaining", 3).Error)
	check(t, services.Tick(nil, 0, time.Now().Add(5*time.Second)))
	if s := f.session(); s.Remaining != 0 || s.Status != 1 {
		t.Fatal(s)
	}
	f.expect(409, "POST", "/api/resume", "", false)
}

func TestPortalFields(t *testing.T) {
	f := setup(t)
	d := decode(t, f.expect(200, "GET", "/portal-settings", "", false))["data"].(obj)
	for _, k := range []string{"brandTitle", "viewRates", "timesessionmerge", "timeSessionMerge", "banners", "bannerSettings", "rates", "buyVoucher", "insertCoinAutoClaim"} {
		if d[k] == nil {
			t.Error(k)
		}
	}
	d = decode(t, f.expect(200, "GET", "/api/portal-user/auth", "", false))["data"].(obj)
	for _, k := range []string{"status", "ip", "mac", "remainingTime", "remainingCredit", "mainvendo_enabled", "pauseStatus", "pauseRemaining", "pauseTimeLimit", "is_allowed_mac", "Mode", "expiryTime", "totalPeso", "equivMinutes", "timeSession"} {
		if d[k] == nil {
			t.Error(k)
		}
	}
	if d["mac"] != mac {
		t.Fatal(d)
	}
	settings := decode(t, f.expect(200, "GET", "/portal-settings", "", false))["data"].(obj)
	if settings["brandTitle"] != "VerizonX" {
		t.Fatalf("unexpected default title: %v", settings["brandTitle"])
	}
	check(t, config.DB.Exec("UPDATE tbl_settings SET title=?,portalannouncement=?", "Local WiFi", "Welcome").Error)
	settings = decode(t, f.expect(200, "GET", "/portal-settings", "", false))["data"].(obj)
	if settings["brandTitle"] != "Local WiFi" || settings["portalAnnouncements"] != "Welcome" {
		t.Fatal("custom portal settings not preserved")
	}
}

func TestReconciliationQueries(t *testing.T) {
	f := setup(t)
	f.expect(200, "POST", "/api/portal-user/reset-checking", "", false)
	check(t, services.AddSessionTime(mac, "10.0.0.20", 0, 0, 6))
	active, err := models.ActiveSessions(config.DB)
	check(t, err)
	if len(active) != 1 || active[0].MAC != mac {
		t.Fatal(active)
	}
	_, err = models.MACRules(config.DB)
	check(t, err)
	_, err = models.Garden(config.DB)
	check(t, err)
	_, err = models.BlockedSites(config.DB)
	check(t, err)
}

func TestRestoreRejectsWrongSchema(t *testing.T) {
	f := setup(t)
	check(t, services.AddSessionTime(mac, "10.0.0.20", 0, 0, 12))
	p := filepath.Join(t.TempDir(), "bad.db")
	data := f.expect(200, "GET", "/api/admin/backup", "", true).Body.Bytes()
	check(t, os.WriteFile(p, data, 0600))
	db, err := config.OpenDatabase(p, schema)
	check(t, err)
	check(t, db.Exec("DROP TABLE tbl_vouchers").Error)
	pool, err := db.DB()
	check(t, err)
	check(t, pool.Close())
	data, err = os.ReadFile(p)
	check(t, err)
	if w := f.restore(data); w.Code != 400 {
		t.Fatal(w.Code)
	}
	if f.session().Remaining != 720 {
		t.Fatal("partial restore committed")
	}
}

func TestNoFreeClaims(t *testing.T) {
	f := setup(t)
	check(t, config.DB.Exec("ALTER TABLE tbl_settings ADD COLUMN freetimeschedule INTEGER").Error)
	check(t, config.DB.Exec("ALTER TABLE tbl_settings ADD COLUMN freetimesduration INTEGER").Error)
	check(t, config.DB.Exec("UPDATE tbl_settings SET freetimeschedule=1, freetimesduration=30").Error)
	for _, path := range []string{"/api/portal-user/freetime", "/free-time/generate"} {
		f.expect(404, "GET", path, "", false)
		f.expect(405, "POST", path, "", false)
	}
	f.expect(400, "POST", "/api/admin/preferences", `{"section":"free","free":true,"minutes":30}`, true)
	d := decode(t, f.expect(200, "GET", "/api/portal-user/auth", "", false))["data"].(obj)
	if d["hasFreeTime"] != nil || d["freeMinutes"] != nil || d["remainingTime"] != float64(0) {
		t.Fatal(d)
	}
}

func TestShellLF(t *testing.T) {
	for _, path := range []string{"build_openwrt_25_12_6.sh", "openwrt_overlay/etc/init.d/veritonfi", "openwrt_overlay/etc/uci-defaults/99-veritonfi-setup", "openwrt_overlay/usr/bin/veritonfi-console"} {
		b, err := os.ReadFile(path)
		check(t, err)
		if bytes.Contains(b, []byte("\r")) || !bytes.HasPrefix(b, []byte("#!")) {
			t.Errorf("not Unix shell text: %s", path)
		}
	}
}
