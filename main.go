package main

import (
	"bufio"
	_ "embed"
	"fmt"
	"log"
	"net/http"
	"os"
	"time"
	_ "time/tzdata"
	"veritonfi/internal/admin"
	"veritonfi/internal/config"
	"veritonfi/internal/handlers"
	"veritonfi/internal/routes"
	"veritonfi/internal/services"
	"veritonfi/internal/ubus"
	"veritonfi/internal/utils"
)

//go:embed schema.sql
var schema string

func main() {
	if len(os.Args) == 2 && os.Args[1] == "--version" {
		fmt.Println(config.Version)
		return
	}
	if len(os.Args) == 3 && os.Args[1] == "--check-backup" {
		if err := config.CheckSnapshot(os.Args[2]); err != nil {
			log.Fatal(err)
		}
		return
	}
	if len(os.Args) == 2 && os.Args[1] == "--reset-admin" {
		in := bufio.NewScanner(os.Stdin)
		if !in.Scan() {
			os.Exit(1)
		}
		user := in.Text()
		if !in.Scan() {
			os.Exit(1)
		}
		if err := admin.ResetLocal(admin.Directory, user, in.Text()); err != nil {
			log.Print(err)
			os.Exit(1)
		}
		return
	}
	if len(os.Args) >= 3 && os.Args[1] == "--setfont" {
		if err := utils.ApplyConsoleFont(os.Args[2]); err != nil {
			log.Fatalf("[font] %v", err)
		}
		return
	}
	cfg := config.LoadConfig()
	db, err := config.OpenDatabase(cfg.DBSource, schema)
	if err != nil {
		log.Fatal(err)
	}
	config.DB = db
	pool, _ := db.DB()
	defer pool.Close()
	if cfg.Admin == nil {
		log.Print("[admin] unavailable: check account configuration")
	}

	wan, lan := ubus.DetectWANLAN(cfg.WANInterface, cfg.LANInterface)
	if os.Getenv("WAN_IFACE") != "" {
		wan = cfg.WANInterface
	}
	if os.Getenv("LAN_IFACE") != "" {
		lan = cfg.LANInterface
	}
	ubus.LAN = lan
	config.Cfg.WANInterface = wan
	config.Cfg.LANInterface = lan
	log.Printf("[net] detected WAN=%s LAN=%s", wan, lan)

	if cfg.PersistNetwork {
		if err := ubus.EnsureNftTable(wan, lan, cfg.ServerPort, true); err != nil {
			log.Fatalf("[nft] init failed: %v", err)
		}
		if err := utils.ApplySQMFromFile(lan, "configs/sqm_settings.json", 50000); err != nil {
			log.Printf("[sqm] warning: %v", err)
		}

		services.SyncAccessLocked()
		handlers.ReconcileSystemRules(lan)
	}

	go services.CoinMgr.StartRXDListener(cfg.SerialPort)
	config.Event("Hotspot service started")
	go services.StartSessionTicker(180)

	addr := ":" + cfg.ServerPort
	log.Printf("[VerizonX] Piso WiFi listening on %s", addr)
	server := &http.Server{Addr: addr, Handler: routes.NewRouter(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 60 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	if err := server.ListenAndServe(); err != nil {
		log.Fatalf("[veritonfi] server error: %v", err)
	}
}
