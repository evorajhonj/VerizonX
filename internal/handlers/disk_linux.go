package handlers

import (
	"syscall"
	"veritonfi/internal/config"
)

func diskUsage() M {
	var s syscall.Statfs_t
	if syscall.Statfs(config.Cfg.DBSource, &s) != nil || s.Blocks == 0 {
		return nil
	}
	size := uint64(s.Bsize)
	return M{"total": s.Blocks * size, "used": (s.Blocks - s.Bfree) * size}
}
