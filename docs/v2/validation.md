# Qualification, migration and release gates

[Plan](README.md) · [v1 hardware profiles](../hardware-profiles.md) · [Reader contract](../coin-rxd.md) · [v1 update design](../updates.md)

## Do not drop 32-bit netbooks

Plan for two Rust Linux targets and four boot combinations. The [Rust target table](https://doc.rust-lang.org/rustc/platform-support.html) lists i686-unknown-linux-musl with a Pentium 4 baseline and musl 1.2.5. Validate the exact Rust, C compiler, SQLite, libc, kernel and firmware image as one build. A target name is not proof of hardware support.

| CPU target | BIOS | UEFI | Hardware gate |
| --- | --- | --- | --- |
| i686-unknown-linux-musl | Legacy x86 | IA32 loader | Old physical netbook with SSE2 and compatible CPU flags, built-in NIC, USB LAN and USB reader |
| x86_64-unknown-linux-musl | Legacy x86-64 | x64 loader | Acer Veriton X4650G or equivalent mini PC, two working NICs and USB reader |

- Confirm CPU flags, firmware bitness, storage, actual USB device IDs and driver binding. No host-native CPU optimizations. Do not promise pre-SSE2 or mixed-bitness machines. Test IA32 UEFI separately from BIOS.
- Trial topology: ISP modem to onboard WAN; UE306 or second onboard NIC to hotspot LAN; EAP110-Outdoor in bridge mode via its injector. Exercise Allan 1239 and CP2102 only after the electrical checks in the reader contract. Identify NICs by stable hardware identity, not enumeration order.
- Cross-build both targets on every change. Boot four VM profiles before tagging. A VM pass is not a physical reader pass. Record cold boots, power recovery, sleep/lid behavior, USB reordering, thermal throttling, link resets and sustained traffic.
- Probe 32-bit time handling across 2038, 64-bit byte and revenue counters, disk-full errors and bounded allocation. Reject unbounded database reads or CPU-specific crypto dependencies without a compatible path.

### Proposed performance targets, not measurements

| Trial | Starting budget | Record |
| --- | --- | --- |
| Netbook profile | 512 MiB VM, no swap, 10 simulated active clients plus an operator | Whole-system available RAM, gateway and helper RSS, CPU, event delay and disk writes |
| Idle gateway | Combined app and helper RSS at most 64 MiB | Cold and 30-minute stable values, excluding OS page cache |
| Active netbook | Combined RSS at most 128 MiB; 24-hour soak | Growth trend, peak, dropped connections, rule lag and thermal behavior |
| Payment response | LAN p95 below 500 ms after completed burst | Separate hardware burst interval, database commit, UI notification and rule acknowledgement |
| Capacity study | Repeat at 1, 10, 25 and 50 customers until a budget fails | Advertise only the highest repeatable passing load for that specific host |

Use bounded database caches, streamed exports, paginated tables, downsampled history and a single chart refresh loop. Under pressure, shed diagnostics and history first. Never skip ledger writes. Reserve storage for recovery; stop taking new money before that reserve is exhausted.

## Test the financial boundary

| Scenario | Required result |
| --- | --- |
| 20 phones start together, same slot | Exactly one live owner. No customer sees another customer's balance. Test independent slots with two simulators before the [Sub-Vendo pilot](subvendo.md). |
| Repeated empty starts, abandoned turn, paid cancel | Cooldown applies to empty attempts. Another customer can proceed. Confirmed paid balance survives cancellation and reboot. |
| Simulated and real coin bursts | Run at least 100 trials per configured denomination under concurrent LAN traffic. Compare expected, detected, pending and settled totals. Any unexplained variance blocks release. |
| Pulse arrives during slot handover | No reassignment across generations. Ambiguity creates a review item, not an automatic grant. |
| Duplicate Done, two tabs, network timeout, restart after commit | One charge, one entitlement, one stable receipt. Retries return the same result. |
| Concurrent voucher redemption | Exactly one redemption for a single-use voucher. No cash double count. |
| Router rule fails, ISP outage, manual pause overlaps | Preserve paid time; reconnect only when all holds clear. No access after expiry. |
| Power cut before and after each durable transition | Reconcile committed value; distinguish unrecorded physical input from stored credit. Publish measured uncertainty and checkpoint loss bounds. |
| Payment interrupted by rate edit, update or restore | Original quote remains binding. Drain leases before maintenance. No silent loss or duplicate credit. |
| Log rotation, out-of-space and clock jumps | Financial records remain consistent; degraded mode is visible and stops unsafe sales. |
| Permission or session expiry | Customer cannot view management data; revoked operators lose live streams and write access. |
| Reboot and shutdown | Test only on dedicated bench hardware. Confirm clean close, real power behavior, cold restart and reconciliation, not merely HTTP success. |

## v1 to v2 rehearsal

1. **Inventory without modifying live data.** Compare actual schema versions to [v1 SQL](../../schema.sql). Include configuration outside SQLite. Use synthetic fixtures in CI. Never use a real operator database as a test fixture.
2. **Define conversions.** Settings, rates and banners become validated site/theme versions. Paused sessions and insert-coin records require balance and ownership checks. Transactions and vouchers retain historical IDs in an import namespace. MAC controls, blocked sites and allowed destinations map to policies. Review users separately from owner authentication; require secure re-enrollment when credentials cannot be migrated. Debug logs are not receipts.
3. **Dry run offline.** Make a consistent SQLite backup including outstanding WAL state, preserve configuration and record hashes. Import into a separate v2 database with an import ID. Stop on unknown schema, ambiguous money or missing identity. Map single-box history to the permanent local station. Report rejected rows, counts, time remaining, vouchers, daily totals and pending credit.
4. **Cut over once.** Quiesce new payments, finalize or quarantine in-flight credit, pause billing, snapshot again, rerun checks and start v2 in maintenance mode. Verify portal, admin, network roles and client balances before reopening. Never run two payment writers.
5. **Rollback safely.** Before new sales, revert to the verified v1 snapshot and binary. After new writes, do not restore a stale snapshot automatically. Enter maintenance mode and reconcile or use a separately tested reverse migration. Require an explicit recovery decision.
6. **Separate application and OS updates.** Check package signature, target architecture, version, schema range, free space and compatibility before staging. Test interrupted installs and failed health checks. A v1-to-v2 no-reflash path remains conditional on the existing image supporting the Rust binary, helper, permissions and rollback layout.

## Release scope

Check every enabled profile row in the [feature register](features.md) against its [admin page](admin-menus.md) and customer flow where applicable. Confirm that no remote station listener, selector or empty navigation item is active on the single-box configuration. On opted-in profiles run the [module checks](modules.md), [OTA fault tests](firmware-ota.md) and [station tests](subvendo.md). Financial, authentication and recovery tests remain mandatory even when an optional feature is disabled.

## Release evidence

Per image retain compiler and dependency lock versions, SBOM and notices, image hashes, signed manifest, synthetic test report, migration reconciliation, resource graphs, device inventory and unresolved limitations. Do not publish vendor images, private references, keys, customer identifiers or production backups.

## Phase 1 build gate

Run a locked dependency install, type-check and bundle the admin SPA, run Rust tests and cross-build both musl targets. Check ELF architecture and dynamic dependencies, test static asset delivery, SQLite isolation, reader simulation and SSE on loopback. Record native runs, simulated runs, cross-builds and physical boot results separately. Never open the v1 database or attach a real coin device for this gate.
