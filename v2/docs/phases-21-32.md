# VerizonX v2 · dev.21 integration record

[Roadmap](../ROADMAP.md) · [Matrix](../FEATURE-MATRIX.md)

Development branch only. A phase number describes scope, not a release or a passed gate. Schema 8 adds the operations tables (008_operations.sql). Take an offline snapshot before migration. Do not assume an older binary can open the new database or that an application rollback downgrades it.

## What operators can test

| Phase | Implemented slice | Still open |
| --- | --- | --- |
| 21 | Issue 1–50 vouchers, import one per line, apply time/data/points/validity and pause limits, filter recent records and retire unused codes. Print selected QR tickets or export CSV at issuance. | Conversion from coins or remaining time, more layout options, reprint strategy. |
| 22 | Station pairing, heartbeat, lease-bound pulse events, price multiplier and seller share. | Physical satellite firmware, discovery, disconnected queue tests and independent collection reconciliation. |
| 23 | Shared up/down pools, divided among granted active IPs subject to individual caps. Zero disables a pool. | Real throughput, latency and fairness measurements, CAKE profiles and priority rules. |
| 24 | Preview brand, accent and notice, discard drafts or save. | Reusable themes and validated asset store. No arbitrary HTML execution. |
| 25 | Owner provisions/revokes a sales-only account. Server checks permissions and invalidates revoked sessions. | Custom roles, seller accounts and machine trust. |
| 26 | Manila seven-day totals and CSV with gross receipts, commission, owner-entered expenses and net. | Corrections and full date/channel drilldown. |
| 27 | Active gateway and recent WAN holds in Network. | Multiple uplinks, routing policies, local DNS overrides and failover qualification. |
| 28 | Scheduled snapshot retention (1–30, default 7) pruned after a successful scheduled copy. | Full firmware interruption matrix, notifications and scheduler coverage. |
| 29 | Owner-managed gateway registry with scoped heartbeat tokens, replay check, stale indicator and revocation. | Automatic sender, multi-site tests, configuration rollout and bulk OTA. |
| 30 | Revocable aggregate reporting API and offline CSV reporting tool with optional signed declarative cards. | No marketplace, plugin runtime or AI control of the appliance. |
| 31 | BIOS VM fixtures on x86_64 and i686, simulated Ethernet and serial input, driver inventory checks. | Real CP2102/Allan, USB NIC, netbook boot, storage, power, thermal and firmware compatibility. |
| 32 | Serial checksum, signed app activation and reboot runner, optional endurance mode. | Recorded endurance, independent 100+ network clients, platform-specific restore/rollback, security review and release signoff. |

## Data handling and integration

- Admin actions use the authenticated management listener. Voucher secrets are shown once: only digests persist. Store printed tickets and exported CSV as bearer credentials. QR encodes the code, not a login URL. Imports reject duplicate codes atomically. Retirement preserves receipts.
- Management POSTs below use JSON, **X-VX2: local** and **Authorization: Bearer <station-or-gateway-token>** over trusted HTTPS. Never put a reader token in customer JavaScript. Pair each device separately.
- Reader: POST /api/v2/reader with `{"station":2}` to obtain status and the current lease. New reservations require a recent heartbeat (15 seconds); heartbeat state resets at boot. Send `{"station":2,"burst":{"lease":"<current>","event":"0123456789abcdef","pulses":5}}` with a distinct event identifier per burst. Reuse that identifier for retries. The multiplier changes time, not cash; commission is recorded separately.
- Fleet: POST /api/v2/fleet with `{"seq":1,"version":"dev.21","wan":true,"leases":2}`. Persist the increasing sequence across sender reboots. Stale after 90 seconds. This records telemetry, not commands.
- Reports: GET /api/v2/summary with a separate reporting bearer key. Provides seven-day aggregates and gateway status, not customer-level records. Keep keys out of URLs and logs.
- Offline analysis: `python3 -B tools/sales_mcp.py revenue.csv` speaks stdio to a local client. Optional `--card card.json --trust public.pem` uses a detached Ed25519 signature and a locally trusted key. A card selects allowed measures, not executable code. Example: `{"schema":1,"name":"vx_margin","measures":["net_cents"]}`. Run `python3 -B tools/test_sales_mcp.py` for negative cases. Protocol references: [lifecycle](https://modelcontextprotocol.io/specification/2025-06-18/basic/lifecycle), [tools](https://modelcontextprotocol.io/specification/2025-06-18/server/tools).

## VM qualification

Use the existing Linux lab environment with QEMU, SeaBIOS, e2fsprogs and the matching test key. The original dev.21-VM-only BIOS base images predate the final React navigation fix. The separate dev.21-serial i686 rebuild has the updated UI and stable simulated serial link; it is not in the original checksum list. For fresh combined runs, rebuild the two base images from the same revision and generate matching signed artifacts and checksums. Use the matching signed app packages, not bare images, to evaluate the updated UI. Never distribute lab keys or deploy these fixtures.

```sh
python3 -uB tools/qualify_vm.py artifacts/dev.21-VM-only
```

The runner checks the five local inputs against SHA256SUMS, stages each package in disposable state, requires slot selection [21,21] and boots again. A checksum alone is not proof of origin. Use --recovery to add a separate disposable disk cycle before the signed test on each architecture: hard-stop a sale before commit, recover and replay, then test offline reset and restore. The combined switch has orchestration tests, not a complete platform pass. With --endurance only the last selected architecture runs the additional 86,400 seconds; select each separately with --arch for independent records. A load probe is not a fleet of independent network clients.

### Observed results

- x86_64 BIOS: fresh boot, VLAN and untagged management, DHCP renewal, scheduled snapshot, rollback probe, simulated serial credit, voucher and station persistence, pricing and customer recovery. Separate offline restore retained the pre-restore state. The signed app run verified promotion, reboot and three rounds of 112 loopback HTTP sessions, not 112 separate DHCP devices.
- i686 BIOS: the original PTY test assumed Linux would reuse a port number after unplug. The rebuilt test follows a stable device link. A hard cut before commit left the ₱5 batch unspent, with no receipt or credited time. After reboot, replaying settlement twice produced one receipt and one hour of credit. This was an isolated database fixture, not an actual coin reader. The i686 signed package has not passed the new promotion runner.
- Harness: `python3 -B tools/test_qualify_vm.py` covers stale probe output, modified and duplicate artifacts, and isolation of the recovery path.

Local evidence: Rust suite (37 default, 39 all features), Clippy, frontend build, Chromium fixture checks at 320/360/768/1280, offline report tests and 57 driver/traffic-control checks per image. Browser fixtures check the UI separately from guest API checks. No hardware or live network used.
