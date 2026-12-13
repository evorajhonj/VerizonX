package handlers

import (
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
	"veritonfi/internal/utils"
)

func textFile(name string) string {
	b, _ := os.ReadFile(name)
	return strings.Trim(string(b), " \t\n\r\x00")
}

func counter(name string) *uint64 {
	n, err := strconv.ParseUint(textFile(name), 10, 64)
	if err != nil {
		return nil
	}
	return &n
}

func cpuTimes(source string) []M {
	cpus := []M{}
	for _, line := range strings.Split(source, "\n") {
		cols := strings.Fields(line)
		if len(cols) < 5 || !strings.HasPrefix(cols[0], "cpu") {
			continue
		}
		var all, idle uint64
		for i, v := range cols[1:min(9, len(cols))] {
			n, _ := strconv.ParseUint(v, 10, 64)
			all += n
			if i == 3 || i == 4 {
				idle += n
			}
		}
		if all > 0 {
			cpus = append(cpus, M{"name": cols[0], "total": all, "idle": idle})
		}
	}
	return cpus
}

func memoryStats(source string) M {
	values := map[string]uint64{}
	for _, line := range strings.Split(source, "\n") {
		cols := strings.Fields(line)
		if len(cols) < 2 {
			continue
		}
		n, err := strconv.ParseUint(cols[1], 10, 64)
		if err == nil {
			values[cols[0]] = n * 1024
		}
	}
	total := values["MemTotal:"]
	free, ok := values["MemAvailable:"]
	if !ok {
		if _, found := values["MemFree:"]; !found {
			return nil
		}
		free = values["MemFree:"] + values["Buffers:"] + values["Cached:"]
	}
	if total == 0 || free > total {
		return nil
	}
	return M{"used": total - free, "total": total}
}

func sensor() *float64 {
	for _, pattern := range []string{"/sys/class/thermal/thermal_zone*/temp", "/sys/class/hwmon/hwmon*/temp1_input"} {
		names, _ := filepath.Glob(pattern)
		for _, name := range names {
			n, err := strconv.ParseFloat(textFile(name), 64)
			if err == nil && n > 0 && n < 150000 {
				temp := n / 1000
				return &temp
			}
		}
	}
	return nil
}

func networkStats() []M {
	result := []M{}
	interfaces, _ := net.Interfaces()
	for _, iface := range interfaces {
		if !ubus.ValidInterface(iface.Name) || iface.Flags&net.FlagLoopback != 0 {
			continue
		}
		base := "/sys/class/net/" + iface.Name + "/"
		addresses, _ := iface.Addrs()
		ips := []string{}
		for _, addr := range addresses {
			ips = append(ips, addr.String())
		}
		role := ""
		if iface.Name == config.Cfg.WANInterface {
			role = "WAN"
		} else if iface.Name == config.Cfg.LANInterface {
			role = "LAN"
		}
		vlan := ""
		for _, s := range strings.Fields(textFile("/proc/net/vlan/" + iface.Name)) {
			if vlan == "VID:" {
				vlan = s
				break
			}
			if s == "VID:" {
				vlan = s
			}
		}
		result = append(result, M{"name": iface.Name, "role": role, "vlan": vlan, "up": iface.Flags&net.FlagUp != 0,
			"mac": iface.HardwareAddr.String(), "addresses": ips, "mtu": iface.MTU,
			"rx": counter(base + "statistics/rx_bytes"), "tx": counter(base + "statistics/tx_bytes")})
	}
	return result
}

func snapshot() (M, error) {
	var s models.TblSettings
	if err := config.DB.First(&s).Error; err != nil {
		return nil, err
	}
	var sessions []struct {
		Status int
		Count  int
	}
	if err := config.DB.Model(&models.TblPausedSessions{}).Select("status, count(*) AS count").Where("remaining>0").Group("status").Scan(&sessions).Error; err != nil {
		return nil, err
	}
	online, paused := 0, 0
	for _, v := range sessions {
		if v.Status == 0 {
			online = v.Count
		} else if v.Status == 1 {
			paused = v.Count
		}
	}
	var up *float64
	if fields := strings.Fields(textFile("/proc/uptime")); len(fields) > 0 {
		if n, err := strconv.ParseFloat(fields[0], 64); err == nil {
			up = &n
		}
	}
	slot := "Offline"
	if !services.SlotEnabled(s) {
		slot = "Disabled"
	} else if services.SerialConnected() {
		slot = "Online"
	}
	now := time.Now()
	return M{
		"timestamp": now.UnixMilli(), "time": now.Format(time.RFC3339), "timezone": now.Location().String(),
		"architecture": runtime.GOARCH, "cores": runtime.NumCPU(),
		"uptime": up, "temperature": sensor(), "cpu": cpuTimes(textFile("/proc/stat")),
		"ram": memoryStats(textFile("/proc/meminfo")), "disk": diskUsage(),
		"interfaces": networkStats(), "online": online, "paused": paused, "slot": slot,
		"wan": config.Cfg.WANInterface, "lan": config.Cfg.LANInterface,
	}, nil
}

func AdminMonitor(w http.ResponseWriter, r *http.Request) {
	v, err := snapshot()
	if !failed(w, err) {
		utils.JSON(w, 200, v)
	}
}

func AdminSpeedProbe(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Length", fmt.Sprint(1<<20))
	block := make([]byte, 32768)
	for i := 0; i < 32; i++ {
		if _, err := w.Write(block); err != nil {
			return
		}
	}
}
