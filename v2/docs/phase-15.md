# Phase 15 · Appliance networking and offline recovery

**2.0.0-dev.15 · VM-only development images.** No host network, physical disks, USB passthrough, bridge, or external WAN. Use [router_vm.py](../tools/router_vm.py) for dev.15; its topology and expected markers differ from dev.14.

## Activation and trust boundaries

```mermaid
flowchart LR
    ISP[Simulated ISP] <-->|DHCP| WAN[vxwan0]
    WAN --- R[Guest policy and gateway]
    R --- LAN[vxlan0]
    R --- MG[vxmgmt0]
    LAN <-->|Customer portal :8080| C[Phone interface]
    MG <-->|Owner admin :8788| M[Management interface]
    R --- DB[(SQLite)]
    DB --> S[Verified offline backup]
```

- The [activation resolver](../apps/gateway/src/setup.rs) reads permanent MAC assignments from the appliance directory. It resolves current kernel names and rejects ambiguous or missing adapters before starting DHCP. The VM harness supplies an explicit disk model guard. An untagged physical machine is **not** enabled by these images.
- The customer portal uses 192.0.2.1:8080. The management listener uses **http://10.15.0.1:8788/admin/** only on a dedicated third VM NIC, with peer 10.15.0.2. This is an in-guest URL, not a host port forward. The test client uses independent socket-pair links, probing from the customer path before bringing up its management interface. The management API retains owner enrollment, cookie, host, origin and request-header checks. No production TLS. Do not bridge it to an actual network. A dual-NIC appliance still needs a trusted management path such as a separately provisioned VLAN.
- **System health → Hotspot DHCP** stores the first reservation (2–253) and lease minutes (2–1440). The two fixed virtual customers take consecutive addresses on 192.0.2.0/24. This is not a general public DHCP pool. The boot script builds matching DHCP and firewall configuration; shaping and lease checks use the same base. Restart the VM to activate changes.
- The [carrier watcher](../tools/vm-carrier) requests DHCP renewal on link return. The simulated ISP is restricted to the test segment. Link failure, address renewal, and origin reachability are checked separately. Existing connection health checks govern session hold and release.
- **Settings → Coin slot calibration** stores debounce and end-of-burst timing. Reader status counts successful reconnections. Automatic mode rechecks the single cp210x candidate while open; loss or ambiguity stops reading and initiates rescan. The guest runs nonbilling bench mode by default. The PTY probe uses 55 ms debounce and 320 ms quiet time, disconnect, reopen, invalid bursts and five-pulse settlement. It is not a USB or coin acceptor electrical test.

## Backup, reset, and recovery

**System health → Create backup → Download verified database** requires an authenticated owner. Save both the SQLite snapshot and displayed SHA-256 outside the VM. The database contains private records and owner credentials in hashed form; the download is not encrypted. Maximum HTTP download: 64 MiB. Logins are removed, and an active reader lease prevents snapshot creation. Device-specific ports and DHCP files are not part of the portable SQLite backup.

The existing offline `restore FILE SHA256` command requires a fresh `VX_DATA_HOME` parent. It verifies the hash and database and will not overwrite an installation. Use only trusted snapshots. This is distinct from reverting a local reset.

[Maintenance](../apps/gateway/src/maintenance.rs) is deliberately not an HTTP endpoint. For the tagged router VM only, the presence of `/etc/vx-recovery` at boot suppresses gateway startup, LAN services and forwarding. The harness reboots without network cards. The local recovery console supports:

~~~sh
verizonx-gateway vm-maintenance factory-reset CONFIRM
verizonx-gateway vm-maintenance recover CONFIRM
~~~

The first command renames the installation to `previous` for rollback. A normal boot without the recovery marker then creates a fresh installation requiring enrollment. The second command returns the retained installation and preserves an intervening installation as `after-reset`. Neither command securely erases records. Existing rollback targets, locked databases and active leases prevent replacement. Rename the marker out of its active path before normal reboot. A reset is not a substitute for an external backup.

## Qualification matrix

From v2 with QEMU/SeaBIOS and OVMF paths configured as in the VM environment:

~~~sh
dir=artifacts/dev.15-qualified-VM-only
(cd "$dir" && sha256sum -c SHA256SUMS)
VX_TEST_RECOVERY=1 python3 -B tools/router_vm.py "$dir"/*x86_64-BIOS*.img.gz
VX_VM_NIC=rtl8139 VX_TEST_SWAP=1 VX_ROOT_MIB=256 python3 -B tools/router_vm.py "$dir"/*i686-BIOS*.img.gz
OVMF=/path/to/OVMF python3 -B tools/boot_vm.py "$dir"/*x86_64-UEFI*.img.gz
~~~

The BIOS harness exercises the network topology and reopens the same disk with reversed enumeration. The second boot reads reservations beginning at .20 with a 15-minute lease. The serial probe uses a separate scratch database to verify backup and restore, invalid digest refusal, session removal, lock refusal, fresh enrollment state, restored balance and receipt. The optional local recovery boot exercises the actual maintenance entry point on the disposable router installation.

The x86_64 UEFI smoke test uses a private OVMF variables copy and checks both the kernel EFI marker and gateway API. GPT growth, Secure Boot, 32-bit UEFI and full routed UEFI operation are not qualified. Automatic partition expansion remains BIOS-only.
