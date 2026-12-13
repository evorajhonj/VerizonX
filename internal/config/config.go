package config

import (
	"fmt"
	"log"
	"os"
	"strings"
	"veritonfi/internal/admin"
	"veritonfi/internal/models"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type AppConfig struct {
	ServerPort     string
	DBSource       string
	WANInterface   string
	LANInterface   string
	SerialPort     string
	Admin          *admin.Account
	PersistNetwork bool
}

var (
	DB  *gorm.DB
	Cfg AppConfig
)

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func LoadConfig() AppConfig {
	Cfg = AppConfig{
		ServerPort:     getEnv("SERVER_PORT", "100"),
		DBSource:       getEnv("DB_SOURCE", "VerizonX.db"),
		WANInterface:   getEnv("WAN_IFACE", "eth0"),
		LANInterface:   getEnv("LAN_IFACE", "eth1"),
		SerialPort:     getEnv("SERIAL_PORT", "/dev/ttyUSB0"),
		PersistNetwork: getEnv("PERSIST_NETWORK", "1") == "1",
	}
	var err error
	if pass := os.Getenv("ADMIN_PASS"); pass != "" {
		Cfg.Admin, err = admin.FromEnv(os.Getenv("ADMIN_USER"), pass)
	} else if os.Getenv("ADMIN_PASS_FILE") == "/etc/veritonfi/admin.pass" || os.Getenv("ADMIN_DIR") == admin.Directory {
		Cfg.Admin, err = admin.Open(admin.Directory)
	}
	if err != nil {
		log.Printf("[admin] cannot load operator account: %v", err)
	}
	return Cfg
}

func OpenDatabase(path, schema string) (*gorm.DB, error) {
	if strings.ContainsAny(path, "?#") || path == "" {
		return nil, fmt.Errorf("invalid DB path")
	}
	db, err := gorm.Open(sqlite.Open(path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=trusted_schema(OFF)&_txlock=immediate"), &gorm.Config{QueryFields: true, Logger: logger.New(log.Default(), logger.Config{LogLevel: logger.Error, ParameterizedQueries: true})})
	if err != nil {
		return nil, err
	}
	pool, err := db.DB()
	if err != nil {
		return nil, err
	}
	pool.SetMaxOpenConns(1)
	pool.SetMaxIdleConns(1)
	if err = validateDB(db, schema); err != nil {
		pool.Close()
		return nil, err
	}
	return db, nil
}

func validateDB(db *gorm.DB, schema string) error {
	var n int64
	if err := db.Raw("SELECT count(*) FROM sqlite_master WHERE type='table'").Scan(&n).Error; err != nil {
		return err
	}
	if n == 0 && schema != "" {
		if err := db.Transaction(func(tx *gorm.DB) error {
			for _, statement := range strings.Split(schema, ";") {
				if sql := strings.TrimSpace(statement); sql != "" {
					if err := tx.Exec(sql).Error; err != nil {
						return err
					}
				}
			}
			if err := tx.Exec(`INSERT INTO tbl_settings
			 (title,portalannouncement,portalbackground,timezone,currencysymbol,mainvendo,insertcoin,insertwindowtime,
			  viewrates,entervoucher,pausetime,pausetimelimit)
			 VALUES ('VerizonX','','violet','Asia/Manila','₱',1,'1',60,'Enable',1,1,5)`).Error; err != nil {
				return err
			}
			return tx.Exec(`INSERT INTO tbl_rates
			 (pulses,amount,time,expiry,note,tminutes,thours,upload,download) VALUES
			 (1,1,15,15,'',15,0,3048,3048),
			 (5,5,60,60,'',0,1,2048,2048),
			 (10,10,180,180,'',0,3,2048,2048)`).Error
		}); err != nil {
			return err
		}
	}
	for _, m := range []any{&models.TblUsers{}, &models.TblRates{}, &models.TblVouchers{}, &models.TblInsertCoins{}, &models.TblPausedSessions{}, &models.TblMacControl{}, &models.TblBlockedSites{}, &models.TblWalledGarden{}, &models.TblSettings{}, &models.Banner{}} {
		if err := db.Limit(1).Find(m).Error; err != nil {
			return fmt.Errorf("incompatible VerizonX table %T: %w", m, err)
		}
	}
	if err := db.Exec("SELECT mac, checking, deleted_at FROM tbl_transactions LIMIT 0").Error; err != nil {
		return err
	}
	return ensureSlotPolicy(db)
}

func GetDatabase() *gorm.DB { return DB }
