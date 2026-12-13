package ubus

import (
	"strings"
	"testing"
	"veritonfi/internal/models"
)

func TestNetworkBatches(t *testing.T) {
	original := nft
	defer func() { nft = original }()
	var batches []string
	nft = func(s string) error { batches = append(batches, s); return nil }
	for _, v := range []string{"-f", "lo", "a b", "eth0;", "../eth0", "a\"", "eth0\n", "abcdefghijklmnop"} {
		if EnsureNftTable("eth0", v, "100", true) == nil {
			t.Error(v)
		}
	}
	if EnsureNftTable("eth0", "eth1", "0", true) == nil {
		t.Fatal("port zero")
	}
	if SyncMACSets([]string{"00:11:22:33:44:zz"}, nil) == nil {
		t.Fatal("bad mac")
	}
	for _, s := range []string{"1-0", "1--2", "99999", "80,", "80;", "-1", "0", "22\n"} {
		if ValidPorts(s) {
			t.Error(s)
		}
	}
	for _, s := range []string{"", "example.org\n", "foo/bar", "../etc", "-foo", "x#", "a..b", "x\\y"} {
		if ValidHost(s) {
			t.Error(s)
		}
	}
	if len(batches) != 0 {
		t.Fatal("command on invalid input")
	}
	for i := 0; i < 2; i++ {
		if err := EnsureNftTable("eth0", "br-lan", "100", true); err != nil {
			t.Fatal(err)
		}
	}
	if len(batches) != 2 || batches[0] != batches[1] || !strings.HasPrefix(batches[0], "add table inet veritonfi\nflush table inet veritonfi\n") || strings.Contains(batches[0], "flush set") {
		t.Fatal(batches)
	}
	const m = "02:00:00:11:aa:bb"
	if err := SyncMACSets([]string{m}, []string{strings.ToUpper(m)}); err != nil {
		t.Fatal(err)
	}
	if strings.Count(batches[2], m) != 1 || strings.Contains(batches[2], "add element inet veritonfi allowed_macs") {
		t.Fatal(batches[2])
	}
	if err := SyncWalledGardenNft([]models.TblWalledGarden{{Website: "192.0.2.3", Ports: "80,443", Trig: "TCP"}}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(batches[3], "192.0.2.3 . 443") || strings.Contains(batches[3], "add element inet veritonfi walled_ips") {
		t.Fatal(batches[3])
	}
	if err := ApplyPortPriorityNft([]PortPriorityRule{{Protocol: "UDP", Priority: "High", Ports: "20-30,443"}}); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(batches[4], "udp dport { 20-30,443 } ip dscp set ef") {
		t.Fatal(batches[4])
	}
}
