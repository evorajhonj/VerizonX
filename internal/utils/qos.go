package utils

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
	"veritonfi/internal/models"
	"veritonfi/internal/ubus"
)

type SQMSettings struct {
	Enabled   string `json:"enabled"`
	Download  string `json:"download"`
	Upload    string `json:"upload"`
	Qdisc     string `json:"qdisc"`
	Script    string `json:"script"`
	LinkLayer string `json:"linklayer"`
	Overhead  string `json:"overhead"`
}

var tcMu sync.Mutex
var tc = func(args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "tc", args...).CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("tc: %w: %.256s", err, out)
	}
	return string(out), nil
}

func ValidRates(d, u int) bool { return d >= 0 && u >= 0 && d <= 10000000 && u <= 10000000 }

func ApplySQM(lan string, kbps int) error {
	if kbps < 1000 || !ValidRates(kbps, 0) {
		return fmt.Errorf("invalid bandwidth")
	}
	return sqm(lan, kbps)
}

func sqm(lan string, kbps int) error {
	if !ubus.ValidInterface(lan) {
		return fmt.Errorf("invalid interface")
	}
	tcMu.Lock()
	defer tcMu.Unlock()
	out, err := tc("qdisc", "show", "dev", lan)
	if err != nil {
		return err
	}
	owned := false
	for _, line := range strings.Split(out, "\n") {
		f := strings.Fields(line)
		if len(f) < 4 || f[3] != "root" {
			continue
		}
		owned = f[1] == "cake" && f[2] == "face:"
		if f[2] != "0:" && !owned {
			return fmt.Errorf("unmanaged root qdisc")
		}
	}
	if kbps == 0 {
		if owned {
			_, err = tc("qdisc", "del", "dev", lan, "root", "handle", "face:")
		}
		return err
	}
	_, err = tc("qdisc", "replace", "dev", lan, "root", "handle", "face:", "cake", "bandwidth", fmt.Sprintf("%dkbit", kbps), "diffserv4", "ethernet", "overhead", "44")
	return err
}

func ApplySQMFromFile(lan, path string, defaultKbps int) error {
	if path != "configs/sqm_settings.json" {
		return fmt.Errorf("invalid SQM path")
	}
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return ApplySQM(lan, defaultKbps)
	}
	if err != nil {
		return err
	}
	var s SQMSettings
	if err = json.Unmarshal(data, &s); err != nil {
		return err
	}
	if strings.EqualFold(s.Enabled, "disabled") {
		return sqm(lan, 0)
	}
	n, err := strconv.Atoi(s.Download)
	if err != nil || n <= 0 || n > 10000 || s.Enabled != "enabled" || s.Qdisc != "cake" {
		return fmt.Errorf("invalid SQM settings")
	}
	return ApplySQM(lan, n*1000)
}

func SyncLimits(lan string, rules []models.TblMacControl) error {
	if !ubus.ValidInterface(lan) {
		return fmt.Errorf("invalid interface")
	}
	for _, r := range rules {
		if !ubus.ValidMAC(r.MAC) || r.ID == 0 || r.ID > 0xffffff || !ValidRates(r.Download, r.Upload) {
			return fmt.Errorf("invalid MAC limit")
		}
	}
	tcMu.Lock()
	defer tcMu.Unlock()
	out, err := tc("qdisc", "show", "dev", lan)
	if err != nil {
		return err
	}
	if !strings.Contains(out, "qdisc clsact ") {
		if len(rules) == 0 {
			return nil
		}
		if _, err = tc("qdisc", "add", "dev", lan, "clsact"); err != nil {
			return err
		}
	}
	for _, dir := range []string{"ingress", "egress"} {
		out, err := tc("filter", "show", "dev", lan, dir, "pref", "49150")
		if err != nil {
			return err
		}
		stale := map[string]bool{}
		for _, line := range strings.Split(out, "\n") {
			fields := strings.Fields(line)
			for i, tok := range fields {
				if tok == "handle" && i+1 < len(fields) && strings.Contains(line, "flower") {
					h, err := strconv.ParseUint(fields[i+1], 0, 32)
					if err == nil && h>>24 == 0x56 {
						stale[fmt.Sprintf("0x%x", h)] = true
					}
				}
			}
		}
		args := func(op, h string) []string {
			return []string{"filter", op, "dev", lan, dir, "protocol", "all", "pref", "49150", "handle", h, "flower"}
		}
		for _, r := range rules {
			key, rate := "src_mac", r.Upload
			if dir == "egress" {
				key, rate = "dst_mac", r.Download
			}
			if rate == 0 {
				continue
			}
			h := fmt.Sprintf("0x56%06x", r.ID)
			if _, err = tc(append(args("replace", h), key, r.MAC, "action", "police", "rate", fmt.Sprintf("%dkbit", rate), "burst", "64k", "conform-exceed", "drop/ok")...); err != nil {
				return err
			}
			delete(stale, h)
		}
		for h := range stale {
			if _, err = tc(args("del", h)...); err != nil {
				return err
			}
		}
	}
	return nil
}
func JSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func Error(w http.ResponseWriter, status int, msg string) {
	JSON(w, status, map[string]string{"status": "error", "error": msg, "message": msg})
}
