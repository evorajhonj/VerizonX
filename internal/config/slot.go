package config

import "gorm.io/gorm"

type SlotPolicy struct {
	Limit   int
	Minutes int
	First   int
	Poll    int
}

func ensureSlotPolicy(db *gorm.DB) error {
	return db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(`CREATE TABLE IF NOT EXISTS tbl_slot_policy (
            id INTEGER PRIMARY KEY CHECK(id=1),
            attempts INTEGER NOT NULL CHECK(attempts BETWEEN 1 AND 100),
            cooldown INTEGER NOT NULL CHECK(cooldown BETWEEN 1 AND 60),
            first_seconds INTEGER NOT NULL CHECK(first_seconds BETWEEN 5 AND 300),
            poll_seconds INTEGER NOT NULL CHECK(poll_seconds BETWEEN 2 AND 30))`).Error; err != nil {
			return err
		}
		return tx.Exec("INSERT OR IGNORE INTO tbl_slot_policy VALUES (1,3,1,15,5)").Error
	})
}

func ReadSlotPolicy(db *gorm.DB) (p SlotPolicy, err error) {
	err = db.Raw("SELECT attempts,cooldown,first_seconds,poll_seconds FROM tbl_slot_policy WHERE id=1").Row().Scan(&p.Limit, &p.Minutes, &p.First, &p.Poll)
	return
}
