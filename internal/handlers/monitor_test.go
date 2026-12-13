package handlers

import "testing"

func TestOpenWrtCounters(t *testing.T) {
	cpus := cpuTimes("cpu 20 1 3 60 4 2 5 5 10 0\ncpu0 20 1 3 60 4 2 5 5 10 0\nintr 25")
	if len(cpus) != 2 || cpus[0]["total"] != uint64(100) || cpus[1]["idle"] != uint64(64) {
		t.Fatalf("incorrect processor counters: %v", cpus)
	}
	ram := memoryStats("MemTotal: 4000 kB\nMemAvailable: 2500 kB\nMemFree: 100 kB")
	if ram["used"] != uint64(1500*1024) || ram["total"] != uint64(4000*1024) {
		t.Fatalf("incorrect memory counters: %v", ram)
	}
	fallback := memoryStats("MemTotal: 4000 kB\nBuffers: 350 kB\nCached: 550 kB\nMemFree: 100 kB")
	if fallback["used"] != uint64(3000*1024) || memoryStats("MemTotal: 4000 kB") != nil {
		t.Fatal("incorrect handling of incomplete memory statistics")
	}
}
