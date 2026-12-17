# VerizonX v2 · Local gateway lab

[Eee PC 1000HA firmware, hardware monitor and A/B rollback](docs/eee-ab.md) · Test candidate only. Use a spare drive. Live cross-kernel upgrade qualification is still pending.

[dev.60 · Appliance integration and native ESP32](docs/dev-60.md) · VM builds only. UEFI and Xtensa tested. [Radio VM and test boundaries](docs/dev-60-vm.md). [HTTPS and A/B qualification](docs/dev-60-qualification.md). [dev.61 · Standard WiFi images and migration](docs/dev-61.md). No hardware or endurance qualification.

[dev.59 · VM networking, radios and stations](docs/dev-59.md) · [dev.54–57 · Admission, coin tiers and firmware trials](docs/dev-54-57.md) · [dev.51–53 · Recovery, readers and network profiles](docs/dev-51-53.md) · [dev.49–50 · Operator access, logs and gateway enrollment](docs/dev-49-50.md) · [dev.47–48 · Station wallets, outage windows and portal](docs/dev-47-48.md) · [dev.46 · Diagnostics](docs/dev-46.md) · [dev.44–45 · Sessions, vouchers and VM checks](docs/dev-44-45.md) · [dev.43 · Pass speeds and shared vouchers](docs/dev-43.md) · [dev.41–42 · Customers, reader and backups](docs/dev-41-42.md) · [dev.40 · Stations, portal and reporting](docs/dev-40.md) · [dev.39 · Serial calibration and payment windows](docs/dev-39.md) · [dev.38 · Session reporting](docs/dev-38.md) · [dev.35–37 · Customers, pauses and portal](docs/dev-35-37.md) · [dev.34 · Accounts, dashboard and cleanup](docs/dev-34.md) · [dev.33 · Gateway keys and live audit](docs/dev-33.md) · [dev.32 · Voucher studio and test evidence](docs/dev-32.md) · [dev.31 · Station identity and queue rules](docs/dev-31.md) · [dev.30 · Sales, stations and session controls](docs/dev-30.md) · [dev.29 · Profiles, session terms and portal editor](docs/dev-29.md) · [dev.25–28 · Access rules, scheduling and coin policies](docs/dev-27.md) · [dev.24 · Verification](docs/dev-24.md) · [dev.22 · Operations and qualification](docs/dev-22.md) · [Phases 21–32 · Integration and remaining gates](docs/phases-21-32.md) · [Phase 20 · Pricing and rewards](docs/phase-20.md) · [Feature matrix](FEATURE-MATRIX.md) · [Roadmap](ROADMAP.md) · [Phase 19](docs/phase-19.md)

[Phase 18 · Durability & automatic VM updates](docs/phase-18.md) · [Feature comparison](docs/feature-comparison.md) · [Phase 17 · LAN, firmware & recovery](docs/phase-17.md) · [Phase 16 · Dual-port HTTPS, backup & OTA](docs/phase-16.md) · [Phase 15 · Appliance networking & recovery](docs/phase-15.md) · [Phase 14 · VM hardware qualification](docs/phase-14.md) · [First-boot setup](docs/phase-13.md) · [Expanded driver profile](docs/driver-setup-audit.md) · [Milestones 7–12 · VM qualification](docs/phase-7-12.md) · [Phase 6 controls and boot lab](docs/phase-6.md) · [Phase 5 operations](docs/phase-5.md) · [Phase 4 network controls](docs/phase-4.md) · [Product plan](../docs/v2/README.md) · [SQLite migration](db/migrations/001_lab.sql) · [Rust tests](apps/gateway/src/tests.rs)

This workspace is independent of v1. **Not production firmware.** The router lab uses three isolated guests and a writable overlay across reboots of the same test disk. The harness discards test disks at exit. It implements a first-owner account, cookie authentication, a singleton reader reservation, simulated coin input, durable receipts and pausable sessions. No v1 database is opened. No real payments or WAN access. Serial calibration never grants time. The separate opt-in Linux serial credit mode accepts test batches; see Phase 5 before enabling it. Captive redirection and traffic shaping run only in the isolated network and VM harnesses. Do not expose or proxy this HTTP development server onto a network.

## Build and start

From this directory, using Windows Node 24 and WSL Ubuntu with Rust and a C compiler:

~~~powershell
cd ui/admin
npm ci
npm run build
cd ../..
wsl -d Ubuntu --exec bash -lc 'CARGO_TARGET_DIR=~/.cache/verizonx-v2-target cargo run --locked'
~~~

On Linux run the same npm steps and use `cargo run --locked` from v2. Use one OS per node_modules install. Rust embeds the production bundle and the independent customer page at build time. For UI development run `npm run dev` from ui/admin alongside the gateway; use the gateway URL for the customer tab. No Node runtime is required on the gateway.

## Enroll once

1. Visit [admin](http://127.0.0.1:8788/admin/). The first launch creates a random code file, not a default password. In Windows Explorer open `\\wsl.localhost\Ubuntu\home\<WSL-user>\.verizonx-v2-lab\enrollment.txt` for the current test installation. For other installations use the path printed by the local process. Never send the code or password in chat.
2. Enter that code, a username (1–48 ASCII letters, digits, dots, underscores or hyphens), and a unique test password (at least 15 characters, at most 256 UTF-8 bytes). The proof is regenerated on an unconfigured restart and consumed at enrollment. Owner registration is not repeated on normal restarts.
3. Use the **same hostname** for each visit. Owner authentication is distinct from customer identity. Passwords are hashed using Argon2id. Login tokens are random, stored as digests, and expire after eight hours, explicit sign-out or gateway restart. Five failed attempts within a minute temporarily throttle the installation. The lab has no account recovery or staff roles yet.

## Test purchase

Use **Stations** to add simulated satellite readers. Each station has its own pending credit and sales. Use **Reader** for the main station.

[Operations](docs/phase-5.md) covers custom rates, limited-time bonuses, one-use vouchers, sales, customer controls, audit history and serial testing. The following example uses simulator defaults.

1. Leave the operator dashboard open. Open the [customer page](http://127.0.0.1:8788/) in another window. A second independent customer requires a separate browser profile or private session. Tabs in one profile represent the same customer.
2. Select **Insert coin** on the customer page. Only the owner can simulate a finalized burst in the **Reader** tab. Each button adds one denomination independently: PHP 1 = 15 min, PHP 5 = 60 min, PHP 10 = 180 min.
3. **Done** settles all unspent credit once. **Save for later** keeps confirmed credit without starting a session. Pause, add time while paused, and resume. A second browser cannot claim the same lease. The initial slot window is 15 seconds, then 30 seconds after each burst, bounded by 120 seconds total. Three empty attempts in five minutes trigger a 60-second cooldown.
4. Browser identity uses a persistent HTTP-only cookie, not the IP or MAC address. Clearing cookies or ending private browsing loses the link to the lab balance. An owner can transfer paused time between profiles under Devices; this does not recover the old cookie or move pending credit.

Open **Network → Limits** to save per-customer upload and download limits. Loopback mode simulates outages; the [Linux network lab](docs/phase-4.md) tests actual DHCP, DNS, shaping and automatic recovery.

## Storage and restart

Persistent state lives in `$VX_DATA_HOME/.verizonx-v2-lab/`, falling back to the home directory as the parent. Keep this on a private local filesystem outside the checkout. The process takes an exclusive lock; choose a different parent and VX_PORT for a second instance. The database is lab-v2.sqlite3, not the v1 database. Never use these lab transactions as real revenue.

A single serialized blocking worker path protects SQLite updates. The migration uses user_version; unfamiliar versions fail closed. A burst ID protects against duplicate ingestion. Finish consumes batches, records the receipt and grants time transactionally. Commands use per-customer replay keys. Confirmed unspent batches survive restart; open leases are closed. The simulator treats successful settlement as immediate access. Active time uses a monotonic clock with five-second checkpoint scheduling and a Ctrl+C checkpoint. Abrupt shutdown may restore extra time since the last successful checkpoint. Downtime is excluded. Stop the gateway with Ctrl+C before copying its database.

## Verification

Tested toolchain: Rust 1.99.0, rustfmt, Clippy, Zig 0.13.0, cargo-zigbuild 0.24.1 and Python 3 on Ubuntu WSL. After building the admin UI:

~~~bash
rustup component add rustfmt clippy
rustup target add i686-unknown-linux-musl x86_64-unknown-linux-musl
# If missing, with Zig on PATH:
cargo install cargo-zigbuild --version 0.24.1 --locked
bash tools/check.sh
# On a Linux kernel supporting both ELF classes:
VX_SMOKE=1 bash tools/check.sh
~~~

Outputs default to ~/.cache/verizonx-v2-target/{i686,x86_64}-unknown-linux-musl/release/verizonx-gateway. Smoke tests use disposable directories, generated credentials and ephemeral loopback ports. Each binary is exercised through setup, two simultaneous reservations, duplicate burst and settlement, pause, restart, sign-in, resume and logout. These tests are not physical hardware or boot tests.

## Source boundaries

- apps/gateway/src/main.rs: loopback HTTP routes, same-origin writes, authenticated status and SSE; auth.rs: enrollment and sessions; ledger.rs: reservations, batch journal, settlement and time.
- ui/admin: React, TypeScript, Vite, Tailwind, shadcn/ui and TanStack Query. Button, Badge and Card adapted from the [shadcn/ui registry](https://ui.shadcn.com/) with local utility and Radix Slot imports. MIT notice in public/shadcn-LICENSE.txt. Local brand assets and Inter fonts with OFL notice in public/.
- ui/customer: HTML/CSS/JavaScript using the real local command API. The richer HTML previews in docs/v2 are mockups. Production network authorization, remote stations and OTA installation remain separate milestones. Project sources follow the [repository license](../LICENSE).