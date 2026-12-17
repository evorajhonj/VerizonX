# Milestones 7–12 · VM qualification

**2.0.0-dev.12 is a development build, not a physical release.** The milestone number is not a measure of production readiness. The [product plan](../../docs/v2/README.md) still requires separate hardware and release gates. V1 is independent.

| Milestone | Implemented and testable | Not established |
| --- | --- | --- |
| 7 · Router | SquashFS BIOS images with a writable guest overlay, loopback-only operator API, fixed private DHCP reservations, local DNS, captive portal and test origin | Public internet routing, arbitrary customer pools, external operator enrollment, real ISP or power-loss durability |
| 8 · Hardware | Virtual Ethernet and serial tests, disconnect and partial burst behavior | Physical Allan 1239, CP2102, UE306, access point and netbook behavior |
| 9 · Network | Input and forwarding policies, source address checks, short-lived paid grants, separate HTB rates, outage hold | Production MAC identity, IPv6 qualification, application prioritization and real-world load |
| 10 · Sub-Vendo | Simulated stations with separate credit, simultaneous readers and per-station receipts | Trusted remote boards, wireless transport, seller management and per-board updates |
| 11 · Updates | Offline signed app staging, local A/B trial, failed health and interruption recovery tests | Download, trusted production keys, installed supervisor, firmware partition switch, module distribution, marketplace and AI/MCP |
| 12 · Validation | Repeatable local checks and isolated VM harness | Production release, hardware qualification, EFI, 24-hour soak, v1 import, independent review and public distribution |

## Isolated router

~~~mermaid
flowchart LR
    A["Client guest · DHCP"] <-->|"socket pair"| R["Router guest · 192.0.2.1"]
    R <-->|"socket pair"| W["Test origin · 198.51.100.2"]
    R --> G["Rust gateway · UID 65534"]
    G -->|"bounded rates + grants"| H["Local policy helper"]
    H --> F["nftables + HTB"]
    G --> DB["Guest overlay · SQLite"]
~~~

[router_vm.py](../tools/router_vm.py) uses temporary copies of a compressed raw disk. Guest links are anonymous socket pairs, not a TAP, host bridge or external NAT. The isolated image selects roles by fixture MACs; do not boot it with real NICs. The operator UI cannot be reached from the simulated public LAN. Use a regular local v2 development instance for dashboard testing. The API probe checks bootstrap reachability, not a paid internet purchase. The reboot marker checks the database file before startup; the separate restore tests verify specific account, time and voucher values. Disks are discarded after the test, not after the first boot.

The privileged helper accepts only the gateway UID and bounded policy data for the two IPs. It has no remote command API. This is a test UID, not dedicated production privilege separation. The guest gateway holds service when policy application fails. The lab's two MAC checks are not authentication.

## Operator and ledger

**Stations** adds up to 15 virtual satellites beside the main reader. The portal shows the selector only when multiple stations are available. Each customer selects one station at a time. Selection cannot change during an open reservation. Credit stays with the original station, including saved amounts. Only the operator may inject simulated satellite pulses. The main serial reader never supplies satellite leases. A station with pending money or an open reservation cannot be disabled. Disablement retains its historical receipts. All stations currently share site tariffs.

[Migration 005](../db/migrations/005_stations.sql) upgrades existing customer profiles to station 1. Stop and back up a previous v2 instance before opening its data. Schema 5 snapshots require a schema 5 restore tool. Avoid using a previous binary with an upgraded data directory.

## Verification

Build the admin bundle as in the [local guide](../README.md). In Linux with the [network prerequisites](phase-4.md), OpenSSL, Rust, Zig and both cross targets:

~~~bash
bash tools/qualify.sh
bash tools/image.sh 64 "$ARCHIVE64" "$APK_CACHE64"
bash tools/image.sh generic "$ARCHIVE32" "$APK_CACHE32"
python3 tools/router_vm.py "$BIOS_SQUASHFS_IMG_GZ"
~~~

Run the last command once per **non-EFI** compressed combined SquashFS image. Use QEMU with TCG, SeaBIOS, e1000 and 384 MiB per guest. The builder checks the expected archive hashes and uses a fresh working directory. Do not apply the VM scripts or firewall files directly on a host. The previous [Phase 6](phase-6.md) single-guest loopback test is not a substitute for this topology.

[slots.py](../tools/slots.py) uses temporary files and a new disposable Ed25519 key to exercise [ota.py](../tools/ota.py). The same built application is signed at multiple test sequence numbers. A candidate is copied to the inactive slot only after verification. A durable trial record preserves the previous active slot until health checks succeed. The sequence floor never moves backwards, even after a failed trial. The test interrupts promotion before confirmation, then reopens state. This demonstrates the offline lab algorithm, not an installed updater, cross-version migration or loss of power on real storage.

## Qualification record · dev.12

Both i686 and x86_64 SquashFS BIOS images completed two full three-guest boots in QEMU TCG. The fresh disk had no previous database. On the same router disk after clean shutdown the service detected the existing database, started successfully and repeated the bootstrap, virtual WAN, DHCP, DNS and HTTP portal probes. The client fetched the portal through portal.vx.test. The virtual network uses a local host record so its IPv4 result is not contradicted by an NXDOMAIN for IPv6. The loader now separates the two firewall tables even without a trailing newline.

- All 18 all-feature Rust tests passed. TypeScript and Vite production build passed.
- Both static CPU builds passed the setup, settlement, serial pseudo-terminal, restore and two-station restart tests. The station test preserved PHP 1 and PHP 5 pending credit independently, then settled exactly PHP 6 total.
- The browser test exercised two separate concurrent reservations, disabled the satellite and verified that the single-reader portal stopped showing the selector.
- The separate two-customer Linux lab loaded both firewall tables. Parallel 1 MiB downloads took 2.06 and 4.12 seconds at 4 and 2 Mbit/s. The outage, manual pause, credit and grant-expiration tests passed.
- Both Linux application targets passed test-key signing, stale version rejection, modified manifest and altered payload rejection, health failure and interrupted child process recovery. No installed firmware was updated.

Local artifacts are in the ignored artifacts/dev.12-vm-only directory. Check them with sha256sum -c SHA256SUMS from that folder. Neither EFI, a physical NIC nor an installed OTA upgrade was qualified. These are disposable VM fixtures, including a guest serial console; do not deploy on an appliance.
