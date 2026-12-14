package handlers

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"veritonfi/internal/config"
	"veritonfi/internal/models"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
	"veritonfi/internal/utils"

	"gorm.io/gorm"
)

const portPrioConfigPath = "configs/port_priority.json"

func ReconcileSystemRules(lan string) {
	if !config.Cfg.PersistNetwork {
		return
	}
	for _, err := range []error{syncLimits(lan), syncGarden(), syncDNS(), ubus.ApplyPortPriorityFromFile(portPrioConfigPath)} {
		if err != nil {
			log.Printf("[network] reconcile: %v", err)
		}
	}
}

func syncLimits(lan string) error {
	all, err := models.MACRules(config.DB)
	if err != nil {
		return err
	}
	var rules []models.TblMacControl
	for _, r := range all {
		if r.Function == 1 {
			rules = append(rules, r)
		}
	}
	return utils.SyncLimits(lan, rules)
}

func syncGarden() error {
	rows, err := models.Garden(config.DB)
	if err != nil {
		return err
	}
	return ubus.SyncWalledGardenNft(rows)
}
func syncDNS() error {
	rows, err := models.BlockedSites(config.DB)
	if err != nil {
		return err
	}
	var domains []string
	for _, r := range rows {
		if ubus.ValidHost(r.SiteName) {
			domains = append(domains, r.SiteName)
		}
	}
	return ubus.SyncBlockedSitesDnsmasq(domains)
}

func AdminMacControlHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	if r.Method == "GET" {
		var list []models.TblMacControl
		if !failed(w, config.DB.Order("id desc").Find(&list).Error) {
			utils.JSON(w, 200, M{"mac_rules": list})
		}
		return
	}
	var req struct {
		MAC, Note        string
		Upload, Download int
		Function         *int
	}
	if r.Method == "DELETE" {
		req.MAC = r.URL.Query().Get("mac")
	} else if json.NewDecoder(r.Body).Decode(&req) != nil || req.Function == nil || *req.Function < 0 || *req.Function > 2 || !utils.ValidRates(req.Download, req.Upload) || (*req.Function == 1 && req.Download == 0 && req.Upload == 0) {
		utils.Error(w, 400, "Invalid rule")
		return
	}
	mac := strings.ToLower(req.MAC)
	if !ubus.ValidMAC(mac) {
		utils.Error(w, 400, "Invalid MAC")
		return
	}
	services.StateMu.Lock()
	defer services.StateMu.Unlock()
	err := config.DB.Transaction(func(tx *gorm.DB) error {
		q := tx.Where("lower(mac)=?", mac)
		if r.Method == "DELETE" {
			return q.Delete(&models.TblMacControl{}).Error
		}
		var rule models.TblMacControl
		if err := q.Limit(1).Find(&rule).Error; err != nil {
			return err
		}
		rule.MAC = mac
		rule.Note = req.Note
		rule.Upload = req.Upload
		rule.Download = req.Download
		rule.Function = *req.Function
		rule.Status = 1
		return tx.Save(&rule).Error
	})
	if failed(w, err) {
		return
	}
	if failed(w, services.SyncAccessLocked()) {
		return
	}
	if config.Cfg.PersistNetwork && failed(w, syncLimits(config.Cfg.LANInterface)) {
		return
	}
	status := "applied"
	if r.Method == "DELETE" {
		status = "deleted"
	}
	utils.JSON(w, 200, M{"status": status, "mac": mac})
}

func AdminBlockedSitesHandler(w http.ResponseWriter, r *http.Request) { sites(w, r, false) }
func AdminWalledGardenHandler(w http.ResponseWriter, r *http.Request) { sites(w, r, true) }
func sites(w http.ResponseWriter, r *http.Request, garden bool) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	key, column := "blocked_sites", "sitename"
	var list any = &[]models.TblBlockedSites{}
	syncAll := syncDNS
	if garden {
		key, column = "walled_garden", "website"
		list = &[]models.TblWalledGarden{}
		syncAll = syncGarden
	}
	if r.Method == "GET" {
		if !failed(w, config.DB.Order("id desc").Find(list).Error) {
			utils.JSON(w, 200, M{key: list})
		}
		return
	}
	host := r.URL.Query().Get(column)
	var req struct{ SiteName, Website, Ports string }
	if r.Method == "POST" {
		if json.NewDecoder(r.Body).Decode(&req) != nil {
			utils.Error(w, 400, "Invalid JSON")
			return
		}
		host = req.SiteName
		if garden {
			host = req.Website
		}
	}
	host = strings.ToLower(host)
	if !ubus.ValidHost(host) || len(host) > 120 || req.Ports != "" && !ubus.ValidPorts(req.Ports) {
		utils.Error(w, 400, "Invalid site or ports")
		return
	}
	services.StateMu.Lock()
	defer services.StateMu.Unlock()
	var err error
	if r.Method == "DELETE" {
		err = config.DB.Where("lower("+column+")=?", host).Delete(list).Error
	} else if garden {
		err = config.DB.Create(&models.TblWalledGarden{Website: host, Ports: req.Ports, Trig: "TCP"}).Error
	} else {
		err = config.DB.Create(&models.TblBlockedSites{SiteName: host, IPAdd: "0.0.0.0", Status: 1}).Error
	}
	if failed(w, err) || config.Cfg.PersistNetwork && failed(w, syncAll()) {
		return
	}
	success(w, "Rules updated", nil)
}

func AdminPortPriorityHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	if r.Method == http.MethodGet {
		raw, err := os.ReadFile(portPrioConfigPath)
		if err != nil {
			utils.JSON(w, http.StatusOK, []ubus.PortPriorityRule{})
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(raw)
		return
	}
	if r.Method == http.MethodPost {
		var rules []ubus.PortPriorityRule
		if err := json.NewDecoder(r.Body).Decode(&rules); err != nil || !ubus.ValidPriorities(rules) {
			utils.Error(w, http.StatusBadRequest, "Invalid rules array")
			return
		}
		services.StateMu.Lock()
		defer services.StateMu.Unlock()
		if failed(w, os.MkdirAll(filepath.Dir(portPrioConfigPath), 0755)) {
			return
		}
		encoded, _ := json.MarshalIndent(rules, "", "  ")
		if err := ubus.AtomicWrite(portPrioConfigPath, encoded, 0644); err != nil {
			utils.Error(w, http.StatusInternalServerError, err.Error())
			return
		}
		if config.Cfg.PersistNetwork {
			if err := ubus.ApplyPortPriorityNft(rules); err != nil {
				utils.Error(w, http.StatusInternalServerError, err.Error())
				return
			}
		}
		utils.JSON(w, http.StatusOK, map[string]any{"status": "applied", "count": len(rules)})
		return
	}
	utils.Error(w, http.StatusMethodNotAllowed, "Unsupported method")
}

func AdminBackupHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	dir, err := os.MkdirTemp("", "veritonfi-")
	if failed(w, err) {
		return
	}
	defer os.RemoveAll(dir)
	name := filepath.Join(dir, "snapshot.db")
	services.StateMu.Lock()
	if services.CoinMgr.PendingLocked() {
		services.StateMu.Unlock()
		http.Error(w, "Finish the current coin session before downloading a backup.", http.StatusConflict)
		return
	}
	err = config.DB.Exec("VACUUM INTO ?", name).Error
	services.StateMu.Unlock()
	if failed(w, err) {
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="VerizonX_%s.db"`, time.Now().Format("20060102_150405")))
	http.ServeFile(w, r, name)
}

func AdminRestoreHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		utils.Error(w, 400, "Invalid upload")
		return
	}
	defer r.MultipartForm.RemoveAll()
	f, header, err := r.FormFile("backup")
	if err != nil {
		utils.Error(w, 400, "Missing backup")
		return
	}
	defer f.Close()
	if header.Size < 100 || header.Size > 64<<20 {
		utils.Error(w, 400, "Invalid backup size")
		return
	}
	dir, err := os.MkdirTemp("", "veritonfi-")
	if failed(w, err) {
		return
	}
	defer os.RemoveAll(dir)
	name := filepath.Join(dir, "restore.db")
	staged, err := os.OpenFile(name, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if failed(w, err) {
		return
	}
	_, err = io.Copy(staged, f)
	closeErr := staged.Close()
	if failed(w, err) || failed(w, closeErr) {
		return
	}
	services.StateMu.Lock()
	defer services.StateMu.Unlock()
	if services.CoinMgr.PendingLocked() {
		utils.Error(w, 409, "Slot active")
		return
	}
	if err = config.Restore(name); err != nil {
		log.Printf("[restore] %v", err)
		utils.Error(w, 400, "Invalid or incompatible database")
		return
	}
	services.ResetAfterRestoreLocked()
	config.Event("Database restored")
	ReconcileSystemRules(config.Cfg.LANInterface)
	utils.JSON(w, 200, M{"status": "restored"})
}

func AdminSalesSummaryHandler(w http.ResponseWriter, r *http.Request) {
	if !IsAdminAuthed(r) {
		utils.Error(w, 401, "Unauthorized")
		return
	}
	now := time.Now()
	var totals sales
	var err error
	if r.URL.Query().Get("daily") == "1" {
		totals, err = dailyReport(now)
	} else {
		totals, err = salesAt(now)
	}
	if !failed(w, err) {
		utils.JSON(w, 200, totals)
	}
}

type sales struct {
	Week   float64     `json:"week_php"`
	Year   float64     `json:"year_php"`
	Weeks  []dailySale `json:"weeks,omitempty" gorm:"-"`
	Months []dailySale `json:"months,omitempty" gorm:"-"`
	Daily  []dailySale `json:"daily,omitempty" gorm:"-"`
	Today  float64     `json:"today_php"`
	Month  float64     `json:"month_php"`
	Total  float64     `json:"total_php"`
	Active int         `json:"active_clients"`
	Paused int         `json:"paused_clients"`
}

type dailySale struct {
	Date     string  `json:"date"`
	Coins    float64 `json:"coins"`
	Vouchers float64 `json:"vouchers"`
}

func salesAt(now time.Time) (sales, error) {
	var totals sales
	err := config.DB.Raw(`WITH sales AS (
 SELECT transdate,coinamt AS amount FROM tbl_insertcoins WHERE deleted_at IS NULL
 UNION ALL SELECT transdate,amount FROM tbl_vouchers WHERE status=1 AND deleted_at IS NULL)
 SELECT coalesce(sum(CASE WHEN transdate=? THEN amount END),0) today,
 coalesce(sum(CASE WHEN transdate LIKE ? THEN amount END),0) month,coalesce(sum(amount),0) total,
 coalesce(sum(CASE WHEN transdate BETWEEN ? AND ? THEN amount END),0) week,
 coalesce(sum(CASE WHEN transdate LIKE ? THEN amount END),0) year,
 (SELECT count(*) FROM tbl_pausedsessions WHERE status=0 AND remaining>0 AND deleted_at IS NULL) active,
 (SELECT count(*) FROM tbl_pausedsessions WHERE status=1 AND remaining>0 AND deleted_at IS NULL) paused FROM sales`, now.Format(time.DateOnly), now.Format("2006-01")+"%", monday(now).Format(time.DateOnly), now.Format(time.DateOnly), now.Format("2006")+"%").Scan(&totals).Error
	return totals, err
}
