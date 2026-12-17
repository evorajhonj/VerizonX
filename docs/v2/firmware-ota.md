# Firmware and Update Center

[Plan](README.md) · [Interactive simulation](admin-preview.html) · [Qualification](validation.md)

**Choice:** VerizonX builds its own OpenWrt 25.12.6-based x86 image, matching the existing [build baseline](../../build_openwrt_25_12_6.sh). Recheck supported security fixes and pin a maintained patch at release. Rust is the application, not the operating system. Do not redistribute another vendor's image or silently update installed v1 machines.

| Device | Base image inputs | App | Qualification |
| --- | --- | --- | --- |
| Older netbook | [x86/generic](https://downloads.openwrt.org/releases/25.12.6/targets/x86/generic/) SquashFS | i686 Linux musl | BIOS and IA32 UEFI, SSE2, real USB hardware |
| Mini PC | [x86/64](https://downloads.openwrt.org/releases/25.12.6/targets/x86/64/) SquashFS | x86_64 Linux musl | BIOS and x64 UEFI, onboard and USB NICs |
| Remote coin board | Independent, board-specific target | Original station firmware | Approve exact MCU, flash size, bootloader and recovery layout before distributing OTA; no x86 image here |

Use separate tested boot profiles; EFI filenames alone do not prove IA32 boot. Match architecture, firmware boot mode, partition layout and hardware IDs before installation. The current v1 image script is not a v2 OTA installer.

## One update center, four delivery targets

| Target | Payload | Switch and recovery |
| --- | --- | --- |
| Gateway app | Rust executable, embedded UI, schema compatibility manifest | Stage beside current version, health-check and switch; restart the service. Retain last compatible build. |
| Gateway OS | Kernel, drivers, matching root filesystem and release metadata | On qualified v2 dual-slot layouts write only the inactive bootable system, boot once with bounded attempts, confirm health or return to the previous system. Never overwrite the data volume. |
| Modules and themes | Versioned packages, permissions, dependencies and asset hashes | Activate atomically; disable or revert the affected module on failure. Preserve settings and history. |
| Stations | Board-specific, signed image | Test one idle unit first, wait for a healthy reconnect, then bounded batches. Stop on failure. Boards without safe recovery remain manual-only. |

**Not automatic:** stock images do not implement this proposed boot contract for us. Reserve boot control, two independently bootable kernel/root pairs and a separate durable data volume when building v2. Pin bootloader behavior per BIOS/UEFI profile. Keep a verified rescue path. A stock partition layout, insufficient disk or unsupported v1 install must block unattended OS OTA. Offer compatible app-only upgrades or a planned backup, reprovision and restore. Never promise a no-reflash migration until tested.

## Delivery workflow

1. Publish immutable artifacts and signed, expiring metadata to the project's release channel. Use an audited [TUF-style metadata model](https://theupdateframework.io/docs/overview/) with offline root trust, delegated target roles, version counters, rotation and revocation. The controller or a mirror can cache packages, not authorize arbitrary bytes. Never place signing secrets on a gateway.
2. Default to automatic checks, **operator-approved installation**. Show current and proposed versions, release notes, sizes, compatible boards, downtime, backup state, maintenance window and pending sales. Support scheduled installs and importing the same signed bundle offline. A link outage or untrusted clock delays updates, not local service.
3. Verify metadata freshness, target/version, dependencies, hash, signature, schema range, free space and power readiness. Reject expired, replayed, mismatched and corrupted packages. Stage downloads with bounded buffers, resume interrupted transfers and verify again before activation.
4. Stop new sales, drain reservations, preserve unclaimed credit, checkpoint paid time and make a consistent verified backup. Refuse disruptive changes with unsettled inputs. Require a recent independent recovery copy for firmware changes. Persist update progress across restart.
5. After activation check database integrity, management login availability, portal HTTP response, LAN role, access reconciliation, reader status and prior balances. Do not use ISP reachability alone to judge boot success. Mark healthy before resuming sales. Do not roll back user data to a stale snapshot after new transactions.
6. Keep rollback-safe schema changes additive until the old binary is retired. On incompatible migration failure hold maintenance mode for operator recovery. Audit approvals, targets, errors, retries and final state. Local privileged recovery is separate from accepting a remote downgrade.

## Test gates

Interrupt power at download, staging, boot selection and health confirmation. Test invalid signatures, stale metadata, wrong board, full disk, duplicate requests, interrupted backup, incompatible schema and a disconnected station. Compare sales totals, pending coins, vouchers, themes and remaining seconds across each recovery. Require passing results per hardware profile before displaying Install.
