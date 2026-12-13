package handlers

import (
	"errors"
	"math"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"sync"
	"time"

	"veritonfi/internal/admin"
	"veritonfi/internal/config"
)

func setupLAN(r *http.Request) bool {
	if r.Host != "10.0.0.1:100" && r.Host != "10.0.0.1" {
		return false
	}
	local, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	if !ok || !local.IP.Equal(net.IPv4(10, 0, 0, 1)) {
		return false
	}
	peer, err := netip.ParseAddr(clientIP(r))
	return err == nil && netip.MustParsePrefix("10.0.0.0/24").Contains(peer.Unmap())
}

type failures struct {
	count int
	until time.Time
}

type loginGate struct {
	mu     sync.Mutex
	peers  map[string]failures
	shared failures
}

func (g *loginGate) wait(ip string, now time.Time) time.Duration {
	if !now.Before(g.shared.until) {
		g.shared = failures{}
	}
	for key, v := range g.peers {
		if !now.Before(v.until) {
			delete(g.peers, key)
		}
	}
	if v := g.peers[ip]; v.count >= 5 {
		return v.until.Sub(now)
	}
	if g.shared.count >= 30 {
		return g.shared.until.Sub(now)
	}
	return 0
}

func (g *loginGate) failure(ip string, now time.Time) {
	v := g.peers[ip]
	v.count++
	v.until = now.Add(5 * time.Minute)
	g.peers[ip] = v
	if g.shared.count == 0 {
		g.shared.until = now.Add(time.Minute)
	}
	g.shared.count++
}

func retry(w http.ResponseWriter, d time.Duration) {
	w.Header().Set("Retry-After", strconv.Itoa(max(1, int(math.Ceil(d.Seconds())))))
	http.Error(w, "Too many attempts. Please wait.", http.StatusTooManyRequests)
}

func NewAdminLogin() http.HandlerFunc {
	g := &loginGate{peers: make(map[string]failures)}
	return func(w http.ResponseWriter, r *http.Request) {
		account := config.Cfg.Admin
		if account == nil {
			http.Error(w, "Sign-in unavailable.", 503)
			return
		}
		if err := r.ParseForm(); err != nil {
			http.Error(w, "Invalid form.", 400)
			return
		}
		if !g.mu.TryLock() {
			retry(w, time.Second)
			return
		}
		defer g.mu.Unlock()
		ip := clientIP(r)
		if d := g.wait(ip, time.Now()); d > 0 {
			retry(w, d)
			return
		}
		user, pass := r.PostForm.Get("username"), r.PostForm.Get("password")
		change := r.URL.Path == "/admin/account"
		setup := account.Name() == ""
		if change && !IsAdminAuthed(r) {
			http.Error(w, "Sign in again.", 401)
			return
		}
		if setup {
			if change || !setupLAN(r) || account.SetupToken() == "" {
				http.Error(w, "Local setup unavailable.", 403)
				return
			}
		} else {
			if r.PostForm.Has("setup") {
				http.Error(w, "Already configured. Reload to sign in.", 409)
				return
			}
			if change {
				user = account.Name()
			}
			if !account.Verify(user, pass) {
				g.failure(ip, time.Now())
				config.Event("Admin sign-in failed")
				http.Error(w, "Invalid credentials.", 401)
				return
			}
		}

		if setup || change {
			newPass := pass
			if change {
				newPass = r.PostForm.Get("newPassword")
			}
			if newPass != r.PostForm.Get("confirm") {
				http.Error(w, "Passwords do not match.", 400)
				return
			}
			var err error
			if setup {
				err = account.Setup(r.PostForm.Get("setup"), user, newPass)
			} else {
				err = account.Change(r.PostForm.Get("username"), newPass)
			}
			if err != nil {
				g.failure(ip, time.Now())
				switch {
				case errors.Is(err, admin.ErrInvalid):
					http.Error(w, err.Error(), 400)
				case errors.Is(err, admin.ErrUnavailable):
					http.Error(w, "Setup unavailable. Reload the page.", 403)
				default:
					http.Error(w, "Could not save account.", 500)
				}
				return
			}
			delete(g.peers, ip)
			adminSessionsMu.Lock()
			clear(adminSessions)
			adminSessionsMu.Unlock()
			config.Event("Admin account configured")
			AdminLogoutHandler(w, r)
			return
		}
		delete(g.peers, ip)
		config.Event("Admin signed in")
		startAdminSession(w, r)
	}
}
