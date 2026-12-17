# Phase 5 · Vendo operations

**2.0.0-dev.5** is a local development build, not a payment appliance or an installable firmware image. [Migration 003](../db/migrations/003_shop.sql) upgrades v2 SQLite state on startup. Back up the stopped v2 database before upgrading. Earlier v2 binaries cannot open schema 3. No v1 data is imported.

## Owner dashboard

| Tab | Behavior |
| --- | --- |
| Rates | Set base minutes per PHP 1, 5 or 10 coin and an optional bonus. Saving starts the promotion immediately for the specified hours. Use zero bonus to remove it. |
| Vouchers | Issue 1–50 single-use codes for 1–10080 minutes, valid for 1–365 days. Save codes from the response before leaving the tab. The last 100 entries show state and allow revocation of unused valid codes. |
| Customers | Search the network snapshot (up to 100 clients). Set a display name, pause, resume or end a session. End removes remaining time after confirmation, not pending coin credit. A name is not an authentication credential. |
| Sales | Seven daily buckets in Asia/Manila, including today. Receipt counts, settled coin amount, sold minutes and voucher uses. Serial and simulated amounts are separated. This is not cash reconciliation. |
| Audit | Filter the latest 100 persistent events: owner access, settings, session actions, service holds, coin activity and vouchers. Not a tamper-proof log. |
| Reader | Connection, completed bursts, discarded input and calibration or credit mode. Counters reset on process restart. |

Owner writes use POST /api/v2/shop with a tagged action: rate, issue, revoke or session. Rate edits require the current tariff version and no open reader reservation. Session edits require the customer's current revision. The portal uses POST /api/v2/command with action redeem and a request key. Voucher codes are random, case-insensitive and stored as digests. Five invalid attempts per browser identity within one minute throttle further redemption. The portal cannot redeem during a service hold.

A coin's bonus is determined by reservation start, not by receipt time. Time and peso value are stored with each accepted batch. A later rate change does not reprice unspent credit. Only settlement produces a receipt. Voucher redemption adds time in a single transaction without creating a coin receipt or unpausing an already paused customer.

## Serial reader boundary

Select at most one environment variable for a dedicated Linux device when launching the gateway:

| Mode | Input | Ledger |
| --- | --- | --- |
| Default | Neither variable set | Owner simulator only |
| Calibration | VX_BENCH_TTY | Serial observations only; simulator available |
| Serial credit | VX_COIN_TTY | Simulator disabled; a valid burst creates pending credit, not a receipt |

For the Allan 1239 / CP2102 bench, first verify the actual unit's signal and adapter compatibility independently. Use calibration first and a separate test database. Do not share the port with v1 or a live vendo. Example **only for a verified dedicated test port**, from v2 in Linux, after the admin build:

~~~bash
VX_PORT=8789 VX_DATA_HOME="$HOME/.local/share/vx-calibration" VX_BENCH_TTY=/dev/ttyUSB0 cargo run --locked
# Stop calibration before starting the separate serial credit test.
VX_PORT=8789 VX_DATA_HOME="$HOME/.local/share/vx-serial-test" VX_COIN_TTY=/dev/ttyUSB0 cargo run --locked
~~~

The read-only driver supports ttyUSB devices, stable links resolving to them and test PTYs. A nonempty read is one pulse candidate at 300 baud, with a >40 ms debounce and a 280 ms quiet gap. Only 1, 5 and 10 pulses are mapped, one pulse per peso. The first observation pins the active reservation. Settlement and cancellation wait for counting to finish. Invalid, late and unowned bursts are not reassigned. Disconnect discards incomplete input and closes the reservation; previously confirmed credit remains saved. The software cannot inhibit physical coin intake or refund an unconfirmed coin.

**Hardware acceptance still required:** USB buffering can merge pulses or split bursts. Compare repeated individual and closely spaced coins against the actual denominations, confirm no idle credits, then test disconnect, outage and near-expiry behavior with the box out of public use. A PTY cannot establish electrical compatibility or counting accuracy.

## Regression checks

After building the UI, run **VX_SMOKE=1 bash tools/check.sh** under Linux for the Rust suite, static builds, simulated checkout and [virtual serial tests](../tools/serial_smoke.py) on both architectures. The virtual test does not need a physical adapter. See [Phase 4](phase-4.md) for the separate isolated LAN suite.
