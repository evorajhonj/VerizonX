package utils

import (
	"strings"
	"testing"
	"veritonfi/internal/models"
)

func TestTC(t *testing.T) {
	old := tc
	defer func() { tc = old }()
	var calls []string
	current := "qdisc htb 1: root"
	tc = func(a ...string) (string, error) {
		calls = append(calls, strings.Join(a, " "))
		if a[0] == "qdisc" && a[1] == "show" {
			return current, nil
		}
		return "", nil
	}
	if ApplySQM("-x", 1500) == nil || ApplySQM("eth1", -1) == nil || len(calls) != 0 {
		t.Fatal(calls)
	}
	if ApplySQM("eth1", 10000) == nil || len(calls) != 1 {
		t.Fatal("overwrote custom qdisc")
	}
	current = "qdisc mq 0: root"
	if err := ApplySQM("eth1", 10000); err != nil {
		t.Fatal(err)
	}
	r := models.TblMacControl{MAC: "02:11:22:33:44:55", Download: 500, Upload: 200}
	r.ID = 5
	if err := SyncLimits("eth1", []models.TblMacControl{r}); err != nil {
		t.Fatal(err)
	}
	all := strings.Join(calls, "\n")
	for _, want := range []string{"qdisc replace", "src_mac " + r.MAC, "dst_mac " + r.MAC, "500kbit", "200kbit", "handle 0x56000005"} {
		if !strings.Contains(all, want) {
			t.Error(want, all)
		}
	}
	if strings.Contains(all, "qdisc del") {
		t.Fatal(all)
	}
}

func TestConsoleFontParser(t *testing.T) {
	fnt, err := ParsePSFFont("../../openwrt_overlay/etc/veritonfi/terminus.psf.gz")
	if err != nil {
		t.Fatalf("ParsePSFFont failed: %v", err)
	}
	if fnt.Width != 10 || fnt.Height != 20 || fnt.CharCount == 0 {
		t.Fatalf("unexpected font dims: %+v", fnt)
	}
	pitch := (fnt.Width + 7) / 8
	if uint32(len(fnt.KernelBuf)) != fnt.CharCount*32*pitch {
		t.Fatalf("unexpected kernel buffer len: %d", len(fnt.KernelBuf))
	}
	if len(fnt.UniPairs) == 0 {
		t.Fatal("expected Unicode mapping pairs in Terminus PSF2")
	}
}
