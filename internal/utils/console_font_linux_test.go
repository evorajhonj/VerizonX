package utils

import (
	"testing"
	"unsafe"
)

func TestConsoleFontIoctlLayout(t *testing.T) {
	word := unsafe.Sizeof(uintptr(0))
	want := uintptr(20)
	if word == 8 {
		want = 24
	}
	if got := unsafe.Offsetof(consoleFontOp{}.Data); got != want {
		t.Errorf("console font data offset = %d, want %d", got, want)
	}
	if got := unsafe.Offsetof(unimapDesc{}.Entries); got != word {
		t.Errorf("unimap entries offset = %d, want %d", got, word)
	}
}
