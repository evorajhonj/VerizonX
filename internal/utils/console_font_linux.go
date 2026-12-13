//go:build linux

package utils

import (
	"fmt"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

const (
	ioctlKDFONTOP     = 0x4B72
	ioctlPIOUNIMAP    = 0x4B67
	ioctlPIOUNIMAPCLR = 0x4B68
	kdFontOpSet       = 0
)

type consoleFontOp struct {
	Op        uint32
	Flags     uint32
	Width     uint32
	Height    uint32
	CharCount uint32
	_         uint32
	Data      uintptr
}

type unimapInit struct {
	HashSize  uint16
	HashStep  uint16
	HashLevel uint16
}

type unimapDesc struct {
	EntryCount uint16
	_          [6]byte
	Entries    uintptr
}

func ApplyConsoleFont(fontPath string) error {
	fnt, err := ParsePSFFont(fontPath)
	if err != nil {
		return err
	}

	ttys := []string{"/dev/tty1", "/dev/tty0", "/dev/console"}
	var lastErr error
	applied := false

	for _, dev := range ttys {
		f, err := os.OpenFile(dev, os.O_RDWR, 0)
		if err != nil {
			lastErr = err
			continue
		}
		op := consoleFontOp{
			Op:        kdFontOpSet,
			Flags:     0,
			Width:     fnt.Width,
			Height:    fnt.Height,
			CharCount: fnt.CharCount,
			Data:      uintptr(unsafe.Pointer(&fnt.KernelBuf[0])),
		}
		_, _, errno := syscall.Syscall(syscall.SYS_IOCTL, f.Fd(), ioctlKDFONTOP, uintptr(unsafe.Pointer(&op)))
		runtime.KeepAlive(fnt.KernelBuf)
		if errno != 0 {
			lastErr = fmt.Errorf("%s KDFONTOP: %v", dev, errno)
			_ = f.Close()
			continue
		}

		if len(fnt.UniPairs) > 0 && len(fnt.UniPairs) <= 65535 {
			var clr unimapInit
			_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, f.Fd(), ioctlPIOUNIMAPCLR, uintptr(unsafe.Pointer(&clr)))
			desc := unimapDesc{
				EntryCount: uint16(len(fnt.UniPairs)),
				Entries:    uintptr(unsafe.Pointer(&fnt.UniPairs[0])),
			}
			_, _, _ = syscall.Syscall(syscall.SYS_IOCTL, f.Fd(), ioctlPIOUNIMAP, uintptr(unsafe.Pointer(&desc)))
			runtime.KeepAlive(fnt.UniPairs)
		}
		_ = f.Close()
		applied = true
		break
	}

	if !applied {
		return lastErr
	}
	return nil
}
