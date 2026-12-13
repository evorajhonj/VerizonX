package ubus

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"veritonfi/internal/models"
)

type PortPriorityRule struct {
	App      string `json:"app"`
	Ports    string `json:"ports"`
	Priority string `json:"priority"`
	Protocol string `json:"protocol"`
}

var ifaceRE = regexp.MustCompile("^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,14}$")

func ValidInterface(s string) bool { return ifaceRE.MatchString(s) && s != "lo" }
func ValidMAC(s string) bool {
	b, err := net.ParseMAC(s)
	return err == nil && len(b) == 6 && strings.EqualFold(b.String(), s) && s != "00:00:00:00:00:00" && s != "ff:ff:ff:ff:ff:ff"
}

var label = regexp.MustCompile("^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$")

func ValidHost(s string) bool {
	if len(s) > 253 {
		return false
	}
	for _, part := range strings.Split(s, ".") {
		if !label.MatchString(part) {
			return false
		}
	}
	return true
}

func port(s string) int {
	n, err := strconv.Atoi(s)
	if err != nil || n < 1 || n > 65535 || strconv.Itoa(n) != s {
		return 0
	}
	return n
}
func ValidPorts(s string) bool {
	if len(s) > 255 {
		return false
	}
	for _, part := range strings.Split(s, ",") {
		a, b, ok := strings.Cut(part, "-")
		if port(a) == 0 || ok && port(b) <= port(a) {
			return false
		}
	}
	return true
}

func DetectWANLAN(fallbackWAN, fallbackLAN string) (string, string) {
	entries, err := os.ReadDir("/sys/class/net")
	if err != nil {
		return fallbackWAN, fallbackLAN
	}

	var builtin, usb []string
	for _, e := range entries {
		name := e.Name()
		if name == "lo" || strings.HasPrefix(name, "wlan") || strings.HasPrefix(name, "br-") || strings.HasPrefix(name, "docker") {
			continue
		}
		netPath := filepath.Join("/sys/class/net", name)
		devPath := filepath.Join(netPath, "device")
		if _, err := os.Stat(devPath); err != nil {
			continue
		}
		if _, err := os.Stat(filepath.Join(netPath, "wireless")); err == nil {
			continue
		}
		typeBytes, err := os.ReadFile(filepath.Join(netPath, "type"))
		if err != nil || strings.TrimSpace(string(typeBytes)) != "1" {
			continue
		}
		resolved, _ := filepath.EvalSymlinks(devPath)
		if strings.Contains(resolved, "/usb") {
			usb = append(usb, name)
		} else {
			builtin = append(builtin, name)
		}
	}
	sort.Strings(builtin)
	sort.Strings(usb)

	all := append(builtin, usb...)
	if len(all) >= 2 {
		return all[0], all[1]
	}
	if len(all) == 1 {
		return all[0], fallbackLAN
	}
	return fallbackWAN, fallbackLAN
}

func run(input, name string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Stdin = strings.NewReader(input)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("%s: %w: %.512s", name, err, out)
	}
	return out, nil
}

var nft = func(script string) error { _, err := run(script, "nft", "-f", "-"); return err }

func EnsureNftTable(wan, lan, portal string, antiTether bool) error {
	if !ValidInterface(wan) || !ValidInterface(lan) || wan == lan || port(portal) == 0 {
		return fmt.Errorf("invalid network configuration")
	}
	ttl := ""
	if antiTether {
		ttl = fmt.Sprintf(`oifname "%s" ip ttl set 1`, lan)
	}
	return nft(fmt.Sprintf(`add table inet veritonfi
flush table inet veritonfi
table inet veritonfi {
 set allowed_macs { type ether_addr; flags dynamic; }
 set blocked_macs { type ether_addr; flags dynamic; }
 set walled_ips { type ipv4_addr; flags dynamic; }
 set garden_tcp { type ipv4_addr . inet_service; flags interval; auto-merge; }
 set garden_udp { type ipv4_addr . inet_service; flags interval; auto-merge; }
 chain prerouting {
  type nat hook prerouting priority dstnat; policy accept;
  iifname "%[1]s" ether saddr @blocked_macs return
  iifname "%[1]s" ip daddr @walled_ips accept
  iifname "%[1]s" ip daddr . tcp dport @garden_tcp accept
  iifname "%[1]s" ether saddr @allowed_macs accept
  iifname "%[1]s" tcp dport 80 redirect to :%[3]s
 }
 chain forward {
  type filter hook forward priority filter; policy drop;
  iifname "%[1]s" ether saddr @blocked_macs drop
  iifname "%[2]s" oifname "%[1]s" ct state established,related accept
  iifname "%[1]s" oifname "%[2]s" ip daddr @walled_ips accept
  iifname "%[1]s" oifname "%[2]s" ip daddr . tcp dport @garden_tcp accept
  iifname "%[1]s" oifname "%[2]s" ip daddr . udp dport @garden_udp accept
  iifname "%[1]s" oifname "%[2]s" ether saddr @allowed_macs accept
 }
 chain port_prio {
  type filter hook forward priority mangle; policy accept;
 }
 chain mangle_post {
  type filter hook postrouting priority mangle; policy accept;
  %[4]s
 }
 chain postrouting {
  type nat hook postrouting priority srcnat; policy accept;
  oifname "%[2]s" masquerade
 }
}
`, lan, wan, portal, ttl))
}

type set map[string]bool

func replaceSet(name string, values set) string {
	script := "flush set inet veritonfi " + name + "\n"
	var elems []string
	for v := range values {
		elems = append(elems, v)
	}
	if len(elems) > 0 {
		sort.Strings(elems)
		script += "add element inet veritonfi " + name + " { " + strings.Join(elems, ", ") + " }\n"
	}
	return script
}

func SyncMACSets(allow, block []string) error {
	a, b := set{}, set{}
	for _, m := range block {
		if !ValidMAC(m) {
			return fmt.Errorf("invalid blocked MAC")
		}
		b[strings.ToLower(m)] = true
	}
	for _, m := range allow {
		if !ValidMAC(m) {
			return fmt.Errorf("invalid allowed MAC")
		}
		m = strings.ToLower(m)
		if !b[m] {
			a[m] = true
		}
	}
	return nft(replaceSet("blocked_macs", b) + replaceSet("allowed_macs", a))
}

func SyncWalledGardenNft(rows []models.TblWalledGarden) error {
	all, tcp, udp := set{}, set{}, set{}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for _, r := range rows {
		if !ValidHost(r.Website) || r.Ports != "" && !ValidPorts(r.Ports) {
			return fmt.Errorf("invalid garden entry")
		}
		ips, err := net.DefaultResolver.LookupIP(ctx, "ip4", r.Website)
		if err != nil {
			continue
		}
		for _, a := range ips {
			if a.To4() == nil {
				continue
			}
			ip := a.To4().String()
			if r.Ports == "" {
				all[ip] = true
				continue
			}
			for _, p := range strings.Split(r.Ports, ",") {
				key := ip + " . " + p
				switch strings.ToLower(r.Trig) {
				case "tcp", "enabled", "":
					tcp[key] = true
				case "udp":
					udp[key] = true
				case "both":
					tcp[key] = true
					udp[key] = true
				default:
					return fmt.Errorf("invalid protocol")
				}
			}
		}
	}
	return nft(replaceSet("walled_ips", all) + replaceSet("garden_tcp", tcp) + replaceSet("garden_udp", udp))
}

func AtomicWrite(path string, data []byte, mode os.FileMode) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".veritonfi-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if err = f.Chmod(mode); err == nil {
		_, err = f.Write(data)
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), path)
}

func SyncBlockedSitesDnsmasq(domains []string) error {
	var b strings.Builder
	for _, d := range domains {
		if !ValidHost(d) {
			return fmt.Errorf("invalid domain")
		}
		fmt.Fprintf(&b, "address=/%s/#\n", strings.ToLower(d))
	}
	const dir = "/etc/dnsmasq.d"
	st, err := os.Lstat(dir)
	if err != nil || !st.IsDir() {
		return fmt.Errorf("invalid dnsmasq directory")
	}
	if err = AtomicWrite(dir+"/veritonfi_blocked.conf", []byte(b.String()), 0644); err != nil {
		return err
	}
	_, err = run("", "/etc/init.d/dnsmasq", "restart")
	return err
}

func ApplyPortPriorityFromFile(path string) error {
	if path != "configs/port_priority.json" {
		return fmt.Errorf("invalid path")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var rules []PortPriorityRule
	if err := json.Unmarshal(raw, &rules); err != nil {
		return err
	}
	return ApplyPortPriorityNft(rules)
}

func ValidPriorities(rules []PortPriorityRule) bool {
	if len(rules) > 128 {
		return false
	}
	for _, r := range rules {
		if !ValidPorts(r.Ports) {
			return false
		}
		switch strings.ToLower(r.Priority) {
		case "high", "low", "normal", "medium":
		default:
			return false
		}
		switch strings.ToLower(r.Protocol) {
		case "tcp", "udp", "both":
		default:
			return false
		}
	}
	return true
}
func ApplyPortPriorityNft(rules []PortPriorityRule) error {
	if !ValidPriorities(rules) {
		return fmt.Errorf("invalid priority rule")
	}
	var b strings.Builder
	b.WriteString("flush chain inet veritonfi port_prio\n")
	for _, r := range rules {
		dscp := "cs4"
		if strings.EqualFold(r.Priority, "High") {
			dscp = "ef"
		} else if strings.EqualFold(r.Priority, "Low") {
			dscp = "cs1"
		}
		for _, p := range []string{"tcp", "udp"} {
			if !strings.EqualFold(r.Protocol, "both") && !strings.EqualFold(r.Protocol, p) {
				continue
			}
			for _, dir := range []string{"dport", "sport"} {
				fmt.Fprintf(&b, "add rule inet veritonfi port_prio %s %s { %s } ip dscp set %s\n", p, dir, r.Ports, dscp)
			}
		}
	}
	return nft(b.String())
}

var LAN string
var ResolveMAC = resolveMAC

func resolveMAC(ip string) string {
	addr := net.ParseIP(ip)
	if addr == nil || addr.To4() == nil || !ValidInterface(LAN) {
		return ""
	}
	out, err := run("", "ip", "neigh", "show", "to", addr.String(), "dev", LAN)
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(out), "\n") {
		f := strings.Fields(line)
		if len(f) < 4 || f[0] != addr.String() || strings.Contains(line, "FAILED") {
			continue
		}
		for i, v := range f {
			if v == "lladdr" && i+1 < len(f) && ValidMAC(f[i+1]) {
				return strings.ToLower(f[i+1])
			}
		}
	}
	return ""
}
func ReachableMACs() map[string]bool {
	if !ValidInterface(LAN) {
		return nil
	}
	out, err := run("", "ip", "neigh", "show", "dev", LAN)
	if err != nil {
		return nil
	}
	res := map[string]bool{}
	for _, line := range strings.Split(string(out), "\n") {
		if !strings.Contains(line, "REACHABLE") && !strings.Contains(line, "DELAY") {
			continue
		}
		for _, tok := range strings.Fields(line) {
			if ValidMAC(tok) {
				res[strings.ToLower(tok)] = true
			}
		}
	}
	return res
}
