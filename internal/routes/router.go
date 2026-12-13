package routes

import (
	"bytes"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"
	"veritonfi/internal/handlers"
	"veritonfi/internal/utils"
	"veritonfi/portal"
)

func NewRouter() http.Handler {
	mux := http.NewServeMux()
	handle := func(pattern, methods string, h http.HandlerFunc) {
		private := strings.HasPrefix(pattern, "/api/admin/") || strings.HasPrefix(pattern, "/api/system-") || pattern == "/api/coinslot/voucher-generate" || (strings.HasPrefix(pattern, "/admin/") && pattern != "/admin/login" && pattern != "/admin/logout")
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			if !strings.Contains(" "+methods+" ", " "+r.Method+" ") {
				w.Header().Set("Allow", strings.ReplaceAll(methods, " ", ", "))
				http.Error(w, "Method not allowed", 405)
				return
			}
			if private && !handlers.IsAdminAuthed(r) {
				utils.Error(w, 401, "Unauthorized")
				return
			}
			h(w, r)
		})
	}

	handle("/generate_204", "GET", handlers.CaptiveProbeHandler)
	handle("/gen_204", "GET", handlers.CaptiveProbeHandler)
	handle("/hotspot-detect.html", "GET", handlers.CaptiveProbeHandler)
	handle("/library/test/success.html", "GET", handlers.CaptiveProbeHandler)
	handle("/ncsi.txt", "GET", handlers.CaptiveProbeHandler)
	handle("/connecttest.txt", "GET", handlers.CaptiveProbeHandler)
	handle("/redirect", "GET", handlers.CaptiveProbeHandler)

	handle("/api/portal-settings", "GET", handlers.PortalSettingsHandler)
	handle("/api/portal-user/auth", "GET", handlers.AuthenticatePortalUser)
	handle("/api/portal-user/pause", "POST", handlers.PauseHandler)
	handle("/api/portal-user/resume", "POST", handlers.ResumeHandler)
	handle("/api/portal-user/voucherlist", "GET", handlers.PortalUserVoucherList)
	handle("/api/coinslot/start", "POST", handlers.CoinslotStartHandler)
	handle("/api/coinslot/count", "GET", handlers.CoinslotCountHandler)
	handle("/api/coinslot/stop", "POST", handlers.CoinslotStopHandler)
	handle("/api/coinslot/reset", "POST", handlers.CoinslotStopHandler)
	handle("/api/coinslot/voucher-generate", "POST", handlers.CoinslotVoucherGenerateHandler)
	handle("/api/sse/portal", "GET", handlers.SSEPortalHandler)
	handle("/api/sse/coinslot", "GET", handlers.SSEPortalHandler)

	handle("/api/admin/rates", "GET POST", handlers.AdminRatesHandler)
	handle("/api/admin/sqm", "POST", handlers.AdminSQMHandler)
	handle("/api/admin/mac-control", "GET POST DELETE", handlers.AdminMacControlHandler)
	handle("/api/admin/walled-garden", "GET POST DELETE", handlers.AdminWalledGardenHandler)
	handle("/api/admin/blocked-sites", "GET POST DELETE", handlers.AdminBlockedSitesHandler)
	handle("/api/admin/port-priority", "GET POST", handlers.AdminPortPriorityHandler)
	handle("/api/admin/backup", "GET", handlers.AdminBackupHandler)
	handle("/api/admin/restore", "POST", handlers.AdminRestoreHandler)
	handle("/api/admin/sales", "GET", handlers.AdminSalesSummaryHandler)
	handle("/api/admin/live", "GET", handlers.AdminLive)
	handle("/api/admin/monitor", "GET", handlers.AdminMonitor)
	handle("/api/admin/speed-probe", "GET", handlers.AdminSpeedProbe)
	handle("/api/admin/records", "GET", handlers.AdminRecords)
	handle("/api/admin/session", "POST", handlers.AdminSession)
	handle("/api/admin/preferences", "GET POST", handlers.AdminPreferences)
	handle("/api/system-reboot", "POST", handlers.SystemPowerHandler("reboot"))
	handle("/api/system-shutdown", "POST", handlers.SystemPowerHandler("shutdown"))

	handle("/api/insert", "POST", handlers.InsertCoinHandler)
	handle("/api/pause", "POST", handlers.PauseHandler)
	handle("/api/resume", "POST", handlers.ResumeHandler)
	handle("/api/voucher", "POST", handlers.RedeemVoucherHandler)
	login := handlers.NewAdminLogin()
	handle("/admin/login", "POST", login)
	handle("/admin/account", "POST", login)
	handle("/admin/logout", "POST", handlers.AdminLogoutHandler)
	handle("/admin/voucher", "POST", handlers.GenerateVoucherHandler)

	handle("/admin", "GET", handlers.AdminHandler)
	handle("/portal-settings", "GET", handlers.PortalSettingsHandler)
	handle("/rates", "GET", handlers.Rates)
	handle("/rates/by-chipid", "GET", handlers.Rates)
	handle("/datarates", "GET", handlers.Rates)
	handle("/datarates/by-chipid", "GET", handlers.Rates)
	handle("/api/portal-user/device-id", "GET", handlers.Device)
	handle("/api/portal-user/network", "GET", handlers.Device)
	handle("/api/portal-user/reset-checking", "POST", handlers.ResetChecking)
	handle("/api/portal-user/voucher/redeem", "POST", handlers.RedeemVoucherHandler)
	handle("/api/coinslot/session-generate", "POST", handlers.CoinslotStopHandler)

	handle("/", "GET HEAD", static)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.Method != "GET" && r.Method != "HEAD" {
			if origin := r.Header.Get("Origin"); origin != "" {
				u, err := url.Parse(origin)
				if err != nil || !strings.EqualFold(u.Host, r.Host) || (u.Scheme != "http" && u.Scheme != "https") || (u.Scheme == "https") != (r.TLS != nil) {
					http.Error(w, "Invalid origin", 403)
					return
				}
			}
			if r.Header.Get("Sec-Fetch-Site") == "cross-site" {
				http.Error(w, "Forbidden", 403)
				return
			}
			limit := int64(64 << 10)
			if r.URL.Path == "/api/admin/restore" {
				limit = 65 << 20
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
		}
		mux.ServeHTTP(w, r)
	})
}

func static(w http.ResponseWriter, r *http.Request) {
	rel := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	switch rel {
	case "", ".", "index", "index.html":
		handlers.PortalPage(w, r)
		return
	case "admin", "admin/index", "admin/index.html", "admin/login.html":
		if rel != "admin" && !handlers.IsAdminAuthed(r) {
			http.Error(w, "Unauthorized", 401)
			return
		}
		handlers.AdminHandler(w, r)
		return
	}
	if strings.HasPrefix(rel, "admin/") && !handlers.IsAdminAuthed(r) {
		http.Error(w, "Unauthorized", 401)
		return
	}
	if data, err := portal.Assets.ReadFile(rel); err == nil {
		http.ServeContent(w, r, rel, time.Time{}, bytes.NewReader(data))
		return
	}
	if path.Dir(rel) != "uploads/banners" {
		http.NotFound(w, r)
		return
	}
	switch strings.ToLower(path.Ext(rel)) {
	case ".webp", ".png", ".jpg", ".jpeg", ".gif":
	default:
		http.NotFound(w, r)
		return
	}
	if !filepath.IsLocal(rel) || strings.ContainsAny(rel, "\\:") {
		http.NotFound(w, r)
		return
	}
	target := "portal"
	for _, part := range strings.Split(rel, "/") {
		if strings.HasPrefix(part, ".") {
			http.NotFound(w, r)
			return
		}
		target = filepath.Join(target, part)
		if st, err := os.Lstat(target); err == nil && st.Mode()&os.ModeSymlink != 0 {
			http.NotFound(w, r)
			return
		}
	}
	if st, err := os.Lstat(target); err != nil || !st.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	http.ServeFile(w, r, target)
}
