package main

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"veritonfi/internal/admin"
	"veritonfi/internal/config"
	"veritonfi/internal/routes"
)

func TestFirstAdmin(t *testing.T) {
	dir := t.TempDir()
	if _, err := admin.Open(dir); err == nil {
		t.Fatal("unprovisioned setup")
	}
	check(t, os.WriteFile(filepath.Join(dir, "setup.pending"), nil, 0600))
	a, err := admin.Open(dir)
	check(t, err)
	old := config.Cfg
	t.Cleanup(func() { config.Cfg = old })
	config.Cfg.Admin = a
	h := routes.NewRouter()
	request := func(ip, host, path string, v url.Values, c *http.Cookie) *httptest.ResponseRecorder {
		method := "GET"
		if v != nil {
			method = "POST"
		}
		r := httptest.NewRequest(method, path, strings.NewReader(v.Encode()))
		r.Host = host
		r.RemoteAddr = ip + ":2142"
		r = r.WithContext(context.WithValue(r.Context(), http.LocalAddrContextKey, &net.TCPAddr{IP: net.ParseIP("10.0.0.1"), Port: 100}))
		r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		r.Header.Set("X-Forwarded-For", "10.0.0.11")
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	const host = "10.0.0.1:100"
	const peer = "10.0.0.12"
	const pass = "a random test phrase only"
	token := a.SetupToken()
	if token == "" || !strings.Contains(request(peer, host, "/admin", nil, nil).Body.String(), token) {
		t.Fatal("missing setup form")
	}
	fields := url.Values{"username": {"owner"}, "password": {pass}, "confirm": {pass}, "setup": {token}}
	for _, p := range [][2]string{{"192.0.2.9", host}, {peer, "example.org"}} {
		if strings.Contains(request(p[0], p[1], "/admin", nil, nil).Body.String(), token) || request(p[0], p[1], "/admin/login", fields, nil).Code != 403 {
			t.Fatal("setup accepted outside factory LAN")
		}
	}
	login := func(want int) {
		t.Helper()
		if code := request(peer, host, "/admin/login", fields, nil).Code; code != want {
			t.Fatalf("login: %d want %d", code, want)
		}
	}
	fields.Set("setup", "wrong")
	login(403)
	fields.Set("setup", token)
	fields.Set("confirm", "mismatch")
	login(400)
	fields.Set("password", "short")
	fields.Set("confirm", "short")
	login(400)
	fields.Set("password", pass)
	fields.Set("confirm", pass)
	login(303)
	login(409)
	data, err := os.ReadFile(filepath.Join(dir, "admin.json"))
	check(t, err)
	if strings.Contains(string(data), pass) {
		t.Fatal("plaintext password persisted")
	}
	a, err = admin.Open(dir)
	check(t, err)
	config.Cfg.Admin = a
	if a.SetupToken() != "" || !a.Verify("owner", pass) {
		t.Fatal("account did not survive reboot")
	}
	fields.Del("setup")
	fields.Del("confirm")
	fields.Del("username")
	login(401)
	fields.Set("username", "wrong")
	login(401)
	fields.Set("username", "owner")
	res := request(peer, host, "/admin/login", fields, nil)
	if res.Code != 303 {
		t.Fatal("owner unable to sign in")
	}
	cookie := res.Result().Cookies()[0]
	newPass := "changed private passphrase"
	change := url.Values{"username": {"new.owner"}, "password": {"wrong"}, "newPassword": {newPass}, "confirm": {newPass}}
	if request(peer, host, "/admin/account", change, cookie).Code != 401 {
		t.Fatal("skipped reauthentication")
	}
	change.Set("password", pass)
	if request(peer, host, "/admin/account", change, cookie).Code != 303 || request(peer, host, "/api/admin/monitor", nil, cookie).Code != 401 {
		t.Fatal("password change did not revoke sessions")
	}
	a, err = admin.Open(dir)
	check(t, err)
	if !a.Verify("new.owner", newPass) || a.Verify("owner", pass) {
		t.Fatal("incorrect replacement credentials")
	}
	check(t, os.WriteFile(filepath.Join(dir, "admin.json"), []byte("{}"), 0600))
	if _, err = admin.Open(dir); err == nil {
		t.Fatal("invalid file reopened setup")
	}
}

func TestLimitAdminAttempts(t *testing.T) {
	f := setup(t)
	for i := 0; i < 5; i++ {
		f.expect(401, "POST", "/admin/login", "username=admin&password=wrong", false)
	}
	r := f.expect(429, "POST", "/admin/login", "username=admin&password=testonly", false)
	if r.Header().Get("Retry-After") == "" {
		t.Fatal("missing retry delay")
	}
	other := httptest.NewRequest("POST", "/admin/login", strings.NewReader("username=admin&password=testonly"))
	other.RemoteAddr = "10.0.0.119:1234"
	other.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	if f.do(other, false).Code != 303 {
		t.Fatal("locked unrelated IP")
	}
}

func TestLegacyAdmin(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "admin.pass")
	check(t, os.WriteFile(path, []byte("legacy-password\n"), 0600))
	a, err := admin.Open(dir)
	check(t, err)
	if !a.Verify("admin", "legacy-password") || a.SetupToken() != "" {
		t.Fatal("bad migration")
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("plaintext left on disk")
	}
}
