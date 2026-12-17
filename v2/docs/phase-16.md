# Phase 16 · Isolated dual-port appliance

**Version 2.0.0-dev.16.** Only the v2 QEMU fixture may activate these services. No host NIC, disk passthrough, production signing key, public network or physical test is involved. Use the images under `artifacts/dev.16-router-VM-only`. The earlier `dev.16-VM-only` build is superseded.

## Two Ethernet ports

```mermaid
flowchart LR
    ISP[Simulated modem] --- WAN[WAN DHCP]
    WAN --- R[Router VM]
    R --- L[Hotspot Ethernet]
    L -->|Untagged| P[Customer portal · 192.0.2.1:8080]
    L -->|Tagged VLAN 15| M[Management · 10.15.0.1:8788 HTTPS]
    M --- A[Owner workstation · 10.15.0.2]
```

The [guest service](../tools/vm-init) activates the Ethernet parent before creating VLAN 15. The management listener accepts only the tagged interface and the designated peer through the firewall and application checks. The customer listener does not expose owner operations. A VLAN tag or IP alone is not authentication. Never expose the trunk directly to customers. A physical deployment would need verified VLAN isolation on the AP/switch and its management port. This lab does not establish compatibility with an EAP110.

The management URL **inside the private fixture** is `https://10.15.0.1:8788/admin/`. The gateway generates a per-installation self-signed certificate. Its SHA-256 fingerprint is stored at `/etc/verizonx/management.sha256`. Verify it out of band; it is not a publicly trusted certificate. The test guest fetches the unauthenticated page without CA verification and checks anonymous status denial. It sends no credentials. Owner APIs check origin, host, login and request headers. Management cookies carry Secure. Loopback remains HTTP for private service probes.

## Hotspot and backups

- System → Hotspot DHCP: configurable first address, size 2–32 and lease 2–1440 minutes, within 192.0.2.0/24. The first two addresses are reserved; the rest form the dynamic pool. Apply on reboot. The router tracks lease MAC changes and drops stale customer associations. The test profile is not an arbitrary subnet or an unlimited client pool.
- System → Automatic backups: off by default. Choose hourly, 6 hours, 12 hours or daily. Retains seven scheduled snapshots, independently of manual snapshots. Busy coin leases defer the copy. Save an external copy and its SHA-256. Copies contain private owner credentials in hashed form and financial records; storage is not encrypted.
- System → Restore database: upload a trusted SQLite snapshot (64 MiB maximum) and its expected digest. The owner-only endpoint verifies the hash, schema and integrity, removes login sessions and stages a database. This never replaces the live database online. The digest detects corruption, not the identity of the publisher.
- Apply only during [offline recovery](phase-15.md): the fixture must have the recovery marker, be rebooted offline and have no active lease. At the guest recovery console, `verizonx-gateway vm-maintenance restore-upload CONFIRM` retains the old installation in `before-restore`, restores the database and copies the existing port/DHCP files. It refuses an existing rollback target. Previous backup history and scheduling stay with the old installation; configure a new schedule after restoring. Keep that folder until the result is verified.

## Signed app updates

[Packaging](../tools/package_update.py) signs an exact manifest using Ed25519. [The VM launcher](../apps/gateway/src/update.rs) pins a raw 32-byte public key installed by the builder using `VX_UPDATE_PUBLIC`. Keep the private key off the appliance. The supplied packages use a development-only key.

~~~sh
python3 -B tools/package_update.py APP x86_64 17 PRIVATE_KEY test-x86_64.vxu
~~~

In System, upload the matching .vxu. Product, application target, database schema, architecture, ELF header, byte count, SHA-256, signature and increasing sequence are checked. Next boot rechecks the package, records the sequence floor, starts the application as the unprivileged service user, and waits for a loopback bootstrap response. Failure before confirmation leaves the previous slot selected. An interrupted trial cannot lower the sequence floor. The test packages wrap the same dev.16 application as sequence 17 to exercise promotion, not a new product version.

This updates the application only. Kernel, original launcher, privileged network policy and boot firmware do not change. Trial rollback is not a rollback of database migrations or an automatic rollback of failures occurring after confirmation.

## EFI and VM qualification

[EFI provisioning](../tools/efi_vm.py) validates the known fresh GPT/SquashFS layout, primary CRCs, unused tail and backup metadata. It constructs a new regular .img with the requested partition size, recomputes CRCs and relocates the backup table and header. The raw builder's known empty backup area is reconstructed. No existing disk is overwritten. GPT expansion happens before boot, not online. BIOS uses the previous guest preinit growth path.

From v2 with the isolated QEMU and SeaBIOS variables set as in phase 15:

~~~sh
d=artifacts/dev.16-router-VM-only
(cd "$d" && sha256sum -c SHA256SUMS)
VX_BUNDLE="$d/test-i686.vxu" VX_VM_NIC=rtl8139 VX_TEST_SWAP=1 VX_ROOT_MIB=256 python3 -B tools/router_vm.py "$d"/*i686-BIOS*.gz
OVMF=/path/to/OVMF VX_BUNDLE="$d/test-x86_64.vxu" VX_TEST_RECOVERY=1 python3 -B tools/router_vm.py "$d"/*x86_64-UEFI*.gz
python3 -B tools/pool_vm.py "$d"/*x86_64-BIOS*.gz
~~~

The router harness tests changed leases, HTTPS reachability, WAN carrier loss and restoration, serial reconnect, one winner among 16 simultaneous reservation attempts, scheduled backup and recovery. It reconstructs the signed test package from the matching base executable plus the signature and manifest supplied via test console. The app test rejects invalid signatures and stale versions and runs a deliberately unhealthy candidate with a separate ephemeral key in scratch storage. The standalone pool harness uses three additional guest clients and a socket-pair Ethernet hub. Neither is a production throughput benchmark. UEFI targets x86_64 OVMF; Secure Boot, IA32 UEFI and physical machines are outside this qualification.
