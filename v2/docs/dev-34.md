# VerizonX v2 · dev.34

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Previous](dev-33.md)

## Account and activity

- System → Owner supports renaming the owner, password replacement, signing out other owners and viewing the latest 20 owner sign-ins. Only coarse browser and platform labels are recorded. They are client claims, not trusted device identities.
- Optional offline sign-in codes require the existing password. Preparing a replacement issues 21 independent random codes; verification consumes one within ten minutes, leaving 20 single-use login codes. Only hashes are stored. Activation, disabling and credential replacement revoke other owner sessions. Sales viewers do not inherit owner access. The UI warns at three codes remaining. Replace codes before exhausting them or losing the last signed-in session. There is no password-only fallback.
- Backup scope matters: restoring the owner database also restores its code state. Replace the list after recovery. Builds before dev.34 cannot interpret a protected password; disable the challenge before an intentional downgrade.
- Audit filters by category, severity, device, actor and date before pagination or CSV export. Categories and severity are derived from application events, not OS log levels. Retention defaults to off; owners may choose 7–3650 days. Daily pruning preserves the latest 100 audit records and does not remove sales.
- Customers → Preview cleanup rechecks a snapshot of at most 500 inactive zero-time profiles before clearing links and aliases. Connected bindings, station leases, stored payments, members, APs, bans and points are protected. Cleared profiles return on renewed activity. Receipts and customers are not deleted.

## Dashboard and accounting

Revenue uses settled receipt aggregates and Manila calendar boundaries, including zero-sale days. The feed shows five matching sales. Resource figures include the data volume from the hardware inventory, not the size of the whole disk. Interface averages persist in five-minute intervals for 24 hours. Counter resets and long gaps are omitted, never rendered as spikes.

Device history separates grants from billed time. Daily usage starts with this build and counts checkpoint debits, not bandwidth or portal visits. Held time, pauses, restart gaps and unused credit do not count. Daily buckets split at Manila midnight. Days before tracking have no historical backfill.

## Evidence

- 67/67 all-feature and 64/64 default Rust tests; Clippy with warnings denied. Both disconnected guest suites passed 67/67. See artifacts/dev.34/recheck32.log and recheck64.log.
- TypeScript, Vite and mocked Chromium passed at 320, 360, 768 and 1280 px. The browser validated filters, activation forms, cleanup confirmation, charts and period requests. It did not administer a live network.
- Both signed lab updates passed offline verification. No firmware installation or endurance run.
