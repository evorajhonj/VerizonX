package config

import (
	"fmt"
	"os"
)

const Version = "v1.0.1"

func CheckSnapshot(path string) error {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() < 100 {
		return fmt.Errorf("missing or empty database snapshot")
	}
	db, err := OpenDatabase(path, "")
	if err != nil {
		return err
	}
	pool, err := db.DB()
	if err != nil {
		return err
	}
	defer pool.Close()
	var result string
	if err := pool.QueryRow("PRAGMA integrity_check").Scan(&result); err != nil || result != "ok" {
		return fmt.Errorf("snapshot integrity check failed")
	}
	var n int
	if err := pool.QueryRow("SELECT count(*) FROM tbl_settings WHERE deleted_at IS NULL").Scan(&n); err != nil || n == 0 {
		return fmt.Errorf("snapshot missing settings")
	}
	return nil
}
