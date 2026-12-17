# Piso WiFi feature comparison · Phase 18

VerizonX is a development build. Its column describes source or VM behavior, **not** physical qualification. Other columns describe locally inventoried UI evidence, not independently tested capabilities. “?” means not established, not absent. “Module” means terminology was found but the control may not be enabled. No reference firmware was booted.

| Capability | VerizonX v2 | LPB 1.1.7.5 | KitiFi 2.1 stable | TarakiFi 1.8.37 | Adopisoft 6 beta.15 |
|---|---|---|---|---|---|
| Operations | Gateway status, WAN and lease telemetry, diagnostics | Live traffic and system status | System and traffic dashboard | Hardware and WAN status | Resource view |
| Sales | Seven Manila days; receipts, seconds, serial revenue and voucher uses | Sales inventory | Daily reports | Payment channel reports | Hotspot module |
| Customers | Device cookies, aliases, history, pause/resume/end | Merge sessions, adjust time, MAC sync | Members, subscribers, top-ups | Devices and added minutes | Hotspot module |
| Pricing | 1, 5, 10 pulses; configurable minutes and timed bonus | Time and data tariffs | Home rates | System rates | Hotspot module |
| Rewards | No points ledger | Points and prizes | Point balances | ? | ? |
| Station pricing | Shared tariff table | Rate copying | Apply across vendos | Per-sub-vendo | ? |
| Pause | Manual count limit, idle policy, WAN hold | Validity and auto-pause interval | User and tariff limits | Departure, outage, penalties | Idle, amount and outage modules |
| Empty insertions | Exclusive lease; cooldown after repeated empty leases | Limit and reset controls | Coin bans | ? | ? |
| Voucher abuse | Failed-code throttle | ? | Separate voucher bans | ? | ? |
| Vouchers | Batch issue, expiry, redeem once, revoke | Generator and print layout | Generation and HTML/CSS templates | Voucher console | Hotspot module |
| Unspent coins | Confirmed station credit survives restart | ? | User coin balance | Device balance | Stored coins |
| Readers | CP2102 path, timing calibration, simulated PTY | Multi-slot and bill pulse controls | Vendo configuration | Coin settings | Wired reader module |
| Satellite units | Local station simulator, not remote hardware | Multi-coinslot | Vendo list and updates | Detection and binding | LAN / wireless modules |
| Offline sales | WAN hold blocks new coin batches | Stop insertion on outage | ? | Offline policy | ? |
| Portal styling | Brand, notice and accent | Portal editor | Portal templates | Portal studio | Per-network variants |
| Networks | MAC assignment, manual roles, private /24, DHCP pool, DNS | WAN and VLAN | WAN, bridge, VLAN | Network settings | Interfaces |
| Bandwidth | Per-client up/down; guest shaping | Global and per-user | User and portal limits | Per-client or shared pool | Hotspot module |
| Priority | No game presets verified | Port priority | Games and ports | ? | CAKE module |
| Filtering | No operator-managed blocklist verified | Sites and ads | ? | Domains and IPs | ? |
| Operator security | Owner setup, rate limits, HTTPS; approved MAC or VLAN in lab | Subaccounts and permissions | Profile | Account | Admin security module |
| Audit | Owner actions, sales, client history, recent audit events | System and voucher logs | System and hotspot logs | System logs | Logs and device module |
| Scheduled work | Snapshot scheduling | Task schedules | Cron manager | Scheduled reboot | ? |
| Recovery | Scheduled snapshots, upload, offline restore and reversible reset | Backup and restore | Backup manager | System backup | Backup module |
| Updates | Signed app and full disk; VM A/B supervisor | Maintenance | System update | Firmware update | Update views |
| Remote operations | No fleet controller verified | Remote monitoring | ZeroTier | Remote access | ? |
| Per-sale crash test | ₱5 before-commit VM cut, retry and exactly one receipt | ? | ? | ? | ? |
| Concurrent sessions | 112 isolated HTTP identities, not 112 radios | ? | ? | ? | ? |

**Coverage:** LPB: 53 HTML files and 49 JS chunks; KitiFi stable: 38 templates; TarakiFi: 29 templates plus navigation; Adopisoft: 34 templates and 16 module records. KitiFi 2.0.12.115 is a separate image with portal/service evidence only; no usable admin inventory, so no scores were inherited from stable. Private evidence index: reference/Admin-inventory in the local project. No extracted code or UI assets are included here.

**Priorities after qualification:** test many independent DHCP/MAC identities under real policy enforcement, validate paid traffic and clock recovery, then consider per-station pricing, owner-delegated roles, shared bandwidth pools, voucher printing and fleet health. Keep external payment services, e-loading, PPPoE administration and rentals out of the Piso WiFi scope.
