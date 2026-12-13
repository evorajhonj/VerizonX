package config

import (
	"context"
	"errors"
	"fmt"
	"regexp"
)

var tableName = regexp.MustCompile("^(tbl_[a-zA-Z0-9_]+|sqlite_sequence)$")

func Restore(path string) error {
	pool, err := DB.DB()
	if err != nil {
		return err
	}
	ctx := context.Background()
	conn, err := pool.Conn(ctx)
	if err != nil {
		return err
	}
	defer conn.Close()
	if _, err = conn.ExecContext(ctx, "ATTACH DATABASE ? AS incoming", path); err != nil {
		return err
	}
	defer conn.ExecContext(ctx, "DETACH DATABASE incoming")
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var check string
	if err = tx.QueryRow("PRAGMA incoming.integrity_check").Scan(&check); err != nil || check != "ok" {
		return errors.New("invalid integrity")
	}
	var bad int
	if err = tx.QueryRow("SELECT count(*) FROM incoming.tbl_settings WHERE deleted_at IS NULL").Scan(&bad); err != nil || bad == 0 {
		return errors.New("missing settings")
	}
	if err = tx.QueryRow(`SELECT count(*) FROM incoming.sqlite_master i
 WHERE i.type NOT IN ('table','index') OR (i.type='table' AND NOT EXISTS
 (SELECT 1 FROM main.sqlite_master m WHERE m.type='table' AND m.name=i.name AND m.sql=i.sql))`).Scan(&bad); err != nil || bad != 0 {
		return errors.New("incompatible backup schema")
	}
	rows, err := tx.Query("SELECT name FROM main.sqlite_master WHERE type='table' ORDER BY name='sqlite_sequence'")
	if err != nil {
		return err
	}
	var names []string
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil || !tableName.MatchString(name) {
			rows.Close()
			return fmt.Errorf("unexpected table %q", name)
		}
		names = append(names, name)
	}
	if err = rows.Err(); err != nil {
		return err
	}
	for _, name := range names {
		if name == "tbl_slot_policy" {
			var present int
			if err = tx.QueryRow("SELECT count(*) FROM incoming.sqlite_master WHERE type='table' AND name='tbl_slot_policy'").Scan(&present); err != nil {
				return err
			}
			if present == 0 {
				continue
			}
			if err = tx.QueryRow("SELECT count(*) FROM incoming.tbl_slot_policy WHERE id=1").Scan(&present); err != nil || present != 1 {
				return errors.New("missing coin policy")
			}
		}
		if _, err = tx.Exec("DELETE FROM main." + name); err != nil {
			return err
		}
		if _, err = tx.Exec("INSERT INTO main." + name + " SELECT * FROM incoming." + name); err != nil {
			return err
		}
	}
	return tx.Commit()
}
