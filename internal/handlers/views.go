package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"html/template"
	"log"
	"net/http"
	"runtime"
	"strings"
	"time"

	"veritonfi/internal/config"
	"veritonfi/internal/ubus"
	"veritonfi/portal"
)

func render(w http.ResponseWriter, r *http.Request, page *template.Template, data any) {
	var out bytes.Buffer
	if err := page.Execute(&out, data); err != nil {
		log.Printf("[ui] %v", err)
		http.Error(w, "Could not display this page.", 500)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	if r.Method != http.MethodHead {
		_, _ = out.WriteTo(w)
	}
}

func PortalPage(w http.ResponseWriter, r *http.Request) {
	data, err := loadPortalSettings()
	if failed(w, err) {
		return
	}
	ip := clientIP(r)
	mac := ubus.ResolveMAC(ip)
	data["ip"] = ip
	if ubus.ValidMAC(mac) {
		data["mac"] = strings.ToLower(mac)
	}
	render(w, r, portal.Client, data)
}

func dailyReport(now time.Time) (sales, error) {
	totals, err := salesAt(now)
	if err == nil {
		err = loadPeriods(&totals, now)
	}
	return totals, err
}

func AdminHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		account := config.Cfg.Admin
		data := M{}
		if account.Name() == "" {
			if account.SetupToken() == "" || !setupLAN(r) {
				data["Unavailable"] = true
			} else {
				data["Setup"] = account.SetupToken()
			}
		}
		render(w, r, portal.Login, data)
		return
	}
	now := time.Now()
	totals, err := dailyReport(now)
	if failed(w, err) {
		return
	}
	render(w, r, portal.Admin, M{"Version": config.Version, "Arch": runtime.GOARCH, "User": config.Cfg.Admin.Name(), "Writable": config.Cfg.Admin.Writable(), "Date": now.Format("Monday, January 2, 2006"), "Sales": totals})
}

func AdminLive(w http.ResponseWriter, r *http.Request) {
	f, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming unavailable", 500)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	send := func(name string, value any) bool {
		data, err := json.Marshal(value)
		if err != nil {
			return false
		}
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(8 * time.Second))
		if _, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", name, data); err != nil {
			return false
		}
		f.Flush()
		return true
	}
	nextReport := time.Now().Add(30 * time.Second)
	for IsAdminAuthed(r) {
		m, err := snapshot()
		if err != nil || !send("monitor", m) {
			return
		}
		if r.URL.Query().Get("sales") == "1" && !time.Now().Before(nextReport) {
			totals, err := dailyReport(time.Now())
			if err != nil || !send("sales", totals) {
				return
			}
			nextReport = time.Now().Add(30 * time.Second)
		}
		select {
		case <-r.Context().Done():
			return
		case <-tick.C:
		}
	}
}
