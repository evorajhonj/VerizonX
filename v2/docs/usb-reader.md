# Main-vendo USB reader · dev.61 VM test build

New artifacts are under `artifacts/usb/`, not the earlier RC2 directory. This is an engineering build, not a signed release. All four compressed images passed checksum verification. The new startup configuration is in the image, not just the application binary.

## Operation

The VM appliance uses `VX_MANAGED_TTY=auto`. First boot defaults to non-crediting calibration. Existing fixed-mode `VX_BENCH_TTY` and `VX_COIN_TTY` launchers remain mutually exclusive with managed mode. In managed mode an owner can switch the main slot to serial billing under **Reader → Serial connection**. The new settings are stored in the additive serial_gate table, committed with the existing port/baud version and blocked during a main-slot reservation or unresolved burst.

| Adapter family | Linux driver name | Evidence |
| --- | --- | --- |
| CP2102 / CP210x | cp210x | packaged module + simulated sysfs |
| CH340 / CH341 | ch341, ch341-uart | packaged module + simulated sysfs |
| PL2303 | pl2303 | packaged module + simulated sysfs |
| FTDI | ftdi_sio | packaged module + simulated sysfs + QEMU USB serial device |

Auto-selection requires exactly one supported port. Manual selection uses the device path, not a permanent USB identity; recheck after swapping hardware. The VM service runs as nobody with the dialout group. The UI reports live connection, burst count, last pulse count, discards, reconnects and output errors. The RX reader treats observed serial activity as pulses with configurable baud, debounce, quiet window and denomination map. This is not a hardware edge counter.

## Optional SET output

Disabled by default. Requires billing and an explicitly selected port. DTR uses modem-line assertion and TXD uses sustained serial BREAK. The inversion option swaps the requested states. A supported adapter and a matching independent SET interface are required; COUNTER is not SET. An unsupported control operation prevents the reader from reporting ready. The reader requests acceptance only while the main station has an unexpired reservation and service is available; it requests locking on release, expiry or service hold. Without SET the lock is software only. The indicated state is a requested output, not electrical feedback. No guarantee about power loss, port-open transients or adapter unplug behavior.

## Evidence and limits

- 116 Rust tests including fixture driver recognition, ambiguity, expiry, hold and Linux PTY output handling. Virtual TXD BREAK succeeds and unsupported DTR fails closed.
- Both musl gateway builds passed tools/managed_serial.py and tools/serial_smoke.py using Linux PTYs. These exercise non-crediting observations, managed billing, ownership, concurrent requests, outage hold, invalid bursts and disconnect.
- tools/usb_vm.py booted both BIOS images with QEMU usb-serial. Both confirmed ftdi_sio binding, an open ttyUSB0 descriptor in the unprivileged gateway and a responding local API. UEFI images were built and hashed, not booted for this USB test.
- The source dashboard changed after packaging. tools/build_reader_fixture.cjs + tools/reader_ui.cjs passed on the newer standalone React component at 360 and 1280 px. The legacy full-page audit did not recognize its sign-in screen. The exact packaged admin assets passed the full mocked browser audit at 320, 360, 768 and 1280 px (tools/embedded_ui.py, VX_EMBEDDED_UI=1 node tools/ui_audit.cjs).
- No physical adapters, SET circuits, RF, live networks, customer sales or endurance testing. Real coin accuracy and voltage compatibility remain unverified. No v1 changes.
