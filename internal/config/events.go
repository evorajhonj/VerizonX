package config

import (
	"gorm.io/gorm"
	"log"
	"time"
)

func Event(message string) {
	if DB == nil {
		return
	}
	now := time.Now()
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec("INSERT INTO tbl_debug(transdate,transtime,msg) VALUES (?,?,?)", now.Format(time.DateOnly), now.Format(time.TimeOnly), message).Error; err != nil {
			return err
		}
		return tx.Exec("DELETE FROM tbl_debug WHERE id <= (SELECT id FROM tbl_debug ORDER BY id DESC LIMIT 1 OFFSET 500)").Error
	})
	if err != nil {
		log.Printf("[events] %v", err)
	}
}
