# Phase 17 · Routed LAN, disk trials and recovery

**2.0.0-dev.17 · disposable x86 VMs only.** These images deliberately require the router fixture. No host interfaces, physical disks, or real payments were used. V1 does not participate.

## LAN profile

System → Hotspot network stores `first minutes size prefix management` in the appliance's dhcp.conf. Previous two- and three-field formats still work. Use a private IPv4 prefix (e.g. 10.44.0) for a /24 with gateway .1. The default documentation subnet 192.0.2.0/24 is also accepted. The management subnet 10.15.0.0/24 is reserved. The pool admits 2–128 consecutive addresses ending at or before .254; two are fixture reservations. Changes apply on reboot. The prefix feeds dnsmasq, firewall, captive redirects, DNS checks, leases, labels, and per-IP traffic classes. Traffic controls use a single tc batch rather than a subprocess per class.

- VLAN 15 is the default. A trusted management peer uses 10.15.0.2/30.
- Direct mode uses the untagged LAN, with the same owner IP and a specified unicast device MAC. Set the owner workstation's secondary address to 10.15.0.2/30 without changing its default route. Open https://10.15.0.1:8788/admin/ **inside the fixture**. Verify the certificate fingerprint as described in [phase 16](phase-16.md).
- An address and MAC restriction is not a replacement for isolation, TLS verification or owner credentials. Use VLAN mode where feasible. Direct mode assumes a controlled LAN. WAN and customer portal endpoints do not serve admin routes.

## GPT expansion

[Guest preinit](../apps/gateway/src/vm_disk.rs) validates the tagged virtual router disk and the known layout before mounting the writable overlay. On EFI it checks both partition tables, primary/secondary CRCs, disk size, partition boundaries, SquashFS usage and unused sectors. Only a fresh 128 MiB root is expandable. It writes and verifies the new backup header/table first, updates the primary and protective MBR, clears the obsolete backup and requests one restart. On an expanded disk it verifies metadata without resizing again. The host harness adds only empty capacity and checks both GPT copies using sgdisk after that restart. Unknown layouts are refused; this is not a general partition repair tool. Power loss during GPT metadata writes was not tested.

## Signed complete firmware

```mermaid
flowchart LR
    A[Active boot + state pair] --> U[Owner stages .vxf]
    U --> S[Stop VM]
    S --> V[Controller verifies signature and sequence]
    V --> B[New boot disk + cloned state]
    B --> H{Healthy guest?}
    H -->|yes| C[Commit active pointer]
    H -->|no or interrupted| A
```

The new **.vxf** packages contain the complete compressed disk, including boot files, kernel, drivers and application. This is distinct from **.vxu**, the [application-only update](phase-16.md). The image and existing appliance must use matching schema, CPU and boot mode. The pinned Ed25519 key in these artifacts is for development only. The signed fixture uses the same dev.17 build at sequence 18, not a new software version.

This is **controller-assisted VM OTA**, not autonomous in-place flashing. The signed upload requires an owner and a mounted VM state disk; normal single-disk guests hide the full-firmware form. The launcher uses the tagged router boot disk and separate ext4 data image (QEMU model VX17-STATE). The administrator stages the package over HTTPS. Shut down the VM before accessing the disk pair with the controller. It reads pending.vxf via debugfs, rechecks its pinned trust key, signature, hash, size, architecture, target, schema and increasing sequence. The trial runs against a copy of the stopped data disk. The original disk pair stays selected until a successful check. The highest attempted sequence remains reserved even on failure. Inspect status after interruption: active is authoritative; trial may still describe an abandoned attempt. Retain external backups. Space for old slots must be managed separately. Existing application-only updates reside on the data disk and may override a bundled application; avoid mixing the two trial types.

Example controller API (Linux, from v2, configured QEMU paths and private lab directory). Use OVMF only for an EFI profile. The caller must keep the VM stopped during apply. The tool does not mount the guest filesystem on the host.

~~~sh
d=artifacts/dev.17-VM-only
python3 -B tools/firmware_controller.py "$LAB" initialize "$d"/*x86_64-BIOS*.gz "$d/trust.pem" --arch x86_64
python3 -B tools/firmware_controller.py "$LAB" status
# After running the active pair, staging a package, and stopping the guest:
python3 -B tools/firmware_controller.py "$LAB" apply --stopped
~~~

## Verification record

| Exercise | Observed |
|---|---|
| i686 BIOS, RTL8139 | 256 MiB guest growth, reversed adapters, manual role swap, hard QEMU termination after synced checkpoint, database reopen, 29 paired gateway/portal probes over 120 seconds |
| x86_64 OVMF | Guest grew GPT root to 512 MiB; CRC verification, DHCP and HTTPS, 15 paired probes over 62 seconds, offline reset and staged restore |
| Both routers | First boot VLAN; second boot untagged and 10.44.0.20 lease. WAN reacquisition, PTY reconnect, snapshot, 16-way reservation race, app promotion and rejection probes |
| x86_64 BIOS | 128-address pool configuration; three simultaneous dynamic clients, three unique leases and twelve page loads. Same owner IP denied from an unapproved MAC and accepted from the configured MAC |
| Full disk, x86_64 BIOS | Preseeded signed package on guest state disk, full boot of candidate, copied DB reopened, original disk retained. Rejected altered, wrong-architecture and stale packages. Injected controller exit and unhealthy callback retained previous selection |
| Browser | Offline Chromium checks at 320, 360, 768 and 1280 px with API fixtures, not a live gateway. Screenshots in artifacts/dev.17-ui |
| Rust | 24 all-feature tests, 22 default tests, Clippy with warnings denied; UI TypeScript/Vite build |

The full-image test starts from a preseeded upload and uses the controller library with an instrumented health callback; it does not prove browser-to-controller transfer or the standalone CLI end to end. Only x86_64 BIOS exercised complete firmware promotion. Staged SQLite upload and offline restore were tested separately. The forced shutdown followed a sync, not a mid-sale cut. The short stability runs do not constitute a 24-hour endurance result, 128 simultaneous users, physical compatibility, or Secure Boot certification.

## UI audit

- Added a private subnet field, dynamic range validation, direct admin device selection and reboot confirmation. Full firmware is separate from app and database uploads. Narrow forms constrain file inputs and keep feedback visible.
- Customer portal: improved long-label wrapping, keyboard focus, voucher expansion state, time refresh, request timeout and closing a stale coin dialog during disconnect. Checked rate values, pause control, voucher focus and disabled offline purchase.
- Offline test: `NODE_PATH=/path/to/node_modules node tools/ui_audit.cjs` with Playwright Core and matching Chromium. All requests are intercepted. This covers sign-in, overview, System and portal flows, not all possible operations.

## Repeatable VM checks

~~~sh
d=artifacts/dev.17-VM-only
(cd "$d" && sha256sum -c SHA256SUMS)
VX_VM_NIC=rtl8139 VX_TEST_SWAP=1 VX_ROOT_MIB=256 VX_POWER_CUT=1 VX_SOAK_SECONDS=120 VX_BUNDLE="$d/test-i686.vxu" python3 -B tools/router_vm.py "$d"/*i686-BIOS*.gz
OVMF=/path/to/OVMF VX_TEST_RECOVERY=1 VX_SOAK_SECONDS=60 VX_BUNDLE="$d/test-x86_64.vxu" python3 -B tools/router_vm.py "$d"/*x86_64-UEFI*.gz
VX_MAX_POOL=1 python3 -B tools/pool_vm.py "$d"/*x86_64-BIOS*.gz
python3 -B tools/firmware_test.py "$d"/*x86_64-BIOS*.gz "$d/x86_64-bios.vxf" "$d/trust.pem"
python3 -B tools/firmware_interrupt.py "$d"/*x86_64-BIOS*.gz "$d/x86_64-bios.vxf" "$d/trust.pem"
~~~

For a longer run, set VX_SOAK_SECONDS=86400. The harness keeps the temporary disks only during the run. Signing requires a separately protected private key; never commit it. See [firmware packaging](../tools/firmware_vm.py).
