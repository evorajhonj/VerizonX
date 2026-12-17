# First-boot setup · 2.0.0-dev.13

[Gateway lab](../README.md) · [Router VM harness](../tools/router_vm.py)

## Owner workflow

After [owner enrollment](../README.md#enroll-once), the admin opens **Setup** when the port profile is missing or an assigned adapter is absent. Defer setup or reopen it from the admin panel. The customer portal cannot configure hardware. Admin access remains on loopback, not the customer network.

1. **Ports** — inspect Ethernet link, driver and permanent MAC. With one onboard and one USB adapter, the suggestion is onboard WAN (modem) and USB LAN (hotspot AP). This is a topology hint, not a probe for Internet service. Check the cabling, swap roles or select manually. Two onboard adapters require manual selection unless they match the isolated VM fixture.
2. **Hardware** — rescan for CP210x serial adapters and check filesystem capacity and free space. A detected driver does not verify serial permissions, wiring or coin pulses.
3. **Review** — confirm two different adapters and save. VM network changes take effect at next boot. Local development only saves the mapping; it never changes the host interfaces.

For UI work, start the gateway with `VX_SETUP_DEMO=1` and an isolated `VX_DATA_HOME` to display fixture Ethernet devices. Do not use the demo profile for real adapters.

## Device state

- Owner-only GET/POST `/api/v2/setup`. Linux discovery excludes wireless devices and nonpermanent addresses. Saves reject unavailable ports, duplicate roles and stale revisions. A missing port needs operator review; never substitute another NIC based on enumeration order.
- `.verizonx-v2-lab/ports.conf` stores WAN MAC, LAN MAC and revision. Atomic replacement keeps the hardware mapping local, outside SQLite backups. This assigns roles, not new MAC addresses.
- `VX_BENCH_TTY=auto` uses a single cp210x-bound ttyUSB device in nonbilling calibration mode. No automatic selection when multiple readers are present. Serial credit mode still requires an explicit `VX_COIN_TTY`. The guest runs unprivileged and needs device access for physical testing.
- [Guest init](../tools/vm-init) accepts only the disconnected QEMU router pair. It resolves roles before starting DHCP. General physical router activation is not enabled.

## Fresh VM storage

Historical dev.13 provisioning only. The current harness uses [guest-side expansion](phase-14.md).

The compressed BIOS base has a 128 MiB root partition. The router harness provisions a new 512 MiB root partition by default; set `VX_ROOT_MIB` to 128–8192. For a separate test image:

~~~sh
python3 -B tools/provision_vm.py SOURCE.img.gz NEW.img --size-mib 512
~~~

This validates the expected MBR and SquashFS layout and unused tail, then creates a new disk file before overlay initialization. It does not overwrite existing images, resize a mounted filesystem, or expand physical disks. The wizard reports filesystem space, not raw partition size.

## Qualification

Run `VX_SMOKE=1 bash tools/check.sh` after building the UI. The setup smoke test exercises authentication, profile validation, restart persistence and missing devices. For the [isolated router environment](phase-7-12.md), run:

~~~sh
python3 -B tools/router_vm.py "$IMAGE64"
VX_VM_NIC=rtl8139 VX_TEST_SWAP=1 python3 -B tools/router_vm.py "$IMAGE32"
~~~

Both guests passed fresh boot and database reopen with reversed adapter enumeration, 512 MiB partition checks, DHCP, DNS, WAN origin and portal/API checks. The swap case also reverses the virtual cables. The harness writes the guest profile via the test console; the browser and HTTP save path are tested separately. Physical Ethernet, disk expansion and CP2102 pulse acquisition remain unqualified.
