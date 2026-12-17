# dev.40 — Stations, portal identity and reporting

## Satellite protocol

Owner edits to station rates accept an optional array, e.g. `{"action":"rates","station":2,"revision":0,"tiers":[],"counts":[1,2,10]}`. Counts correspond to ₱1, ₱5 and ₱10. Zero disables that coin. Positive entries must be unique and at most 32. Omit counts to preserve the current mapping. The main serial port remains separate. Copying defaults in the station editor uses 1/5/10. Publishing is atomic with the rate revision and blocked during an active lease.

On a paired station, POST /api/v2/reader accepts this heartbeat with the existing bearer credential:

~~~json
{"station":2,"hardware":{"board":"VM32","interface":"eth1","firmware":"1.2","uptime":109}}
~~~

Uptime is in seconds. Hardware fields are optional as a group, reported by the client, not attested. The owner can see the last snapshot and its observation time. Pairing or unpairing clears it. A heartbeat returns the current counts, online flag and lease. The existing 15-second heartbeat window governs availability; a cached hardware snapshot does not prove connectivity.

For a payment, send station and burst only. **burst.pulses is the raw pulse count**, not a peso value. Existing 1/5/10 readers are compatible at defaults. Do not configure non-default mapping on readers that send normalized amounts. The owner simulator still takes face values. Stored payment amounts and points use the resolved denomination. A retry must reuse the event, station, lease and original count. The raw count is stored with the accepted batch transaction so a later mapping change cannot reprice a retry.

## Portal

The editor rasterizes PNG, JPEG or WebP input up to 1 MiB to 32×32 RGBA4444. Only hexadecimal pixel data is persisted, not original image bytes or markup. The customer sends X-VX-Logo on later polls so unchanged pixels are omitted. A local target after payment can focus the session, device or rates section. Hidden rates fall back to session. No external destination is accepted.

## Reporting boundaries

New reporting keys select health (WAN, lease count and build), sales (daily totals), or summary (both). Keys are shown once. Existing unprefixed legacy digests retain combined access. New digests include their scope so older builds cannot inadvertently interpret a restricted key as a combined one. The owner sees the label, scope, issue time and last use, never the digest.

The optional workstation CLI is not installed on the router. Report cards are data-only signed selections of revenue fields. They cannot execute code. The offline library is a different database from the ledger.

~~~sh
python3 tools/report_catalog.py library catalog.json trust.pem list
python3 tools/report_catalog.py library catalog.json trust.pem install vx_margin
python3 tools/report_catalog.py library catalog.json trust.pem configure vx_margin --measure net_cents
python3 tools/report_catalog.py library catalog.json trust.pem enable vx_margin
python3 tools/sales_mcp.py week.csv --library library --catalog catalog.json --trust trust.pem --only vx_margin --status
~~~

These examples assume a signed catalog and card, corresponding pinned public key and an operator export. Configuration disables the card for review. Remove --status to serve over stdio. **Use --only for least privilege**: without an allowlist the full vx_week tool is available. Restart the stdio service after edits. Removing a module keeps its field selection by default. Add --purge to remove that preference; both modes retain the anti-rollback version floor.

## Evidence and limits

- 70 default and 74 all-feature Rust tests passed in WSL2. Clippy passed with warnings denied.
- Separate network fixture: three guests obtained distinct leases in a 128-address configuration. The reserved guest reacquired host 124 and another guest explicitly requesting 124 kept its own lease. All three fetched the portal four times each. Direct HTTPS allowed the owner MAC and denied an unapproved guest. This used the existing x86_64 firmware fixture, not a new dev.40 image.
- 74/74 passed in each disconnected i686 and x86_64 QEMU guest. These run cross-built test executables on cached BIOS fixtures, not a new firmware installation.
- Both release binaries passed loopback satellite, station, session and operator probes. The satellite probe checks active lease protection, telemetry privacy, mapped payment replay after a restart, key isolation and revocation. The session probe covers member/subscriber changes and persisted limits; it does not measure packet throughput.
- TypeScript and Vite build passed. Mocked browser checks at 320, 360, 768 and 1280 px cover logo selection/removal, customer rendering, voucher success focus, station controls and reporting scope selection. Browser fixtures do not prove hardware compatibility.
- Offline module tests cover signature failure, catalog downgrade, permission selection, status, tool denial and reinstall with and without saved settings.
- Both sequence-40 lab app packages passed offline signature, target, schema, replay and tamper checks. This does not demonstrate installation or rollback. Logs are local under artifacts/dev.40.
- No physical hardware or endurance testing. No live AI service, executable marketplace, remote station OTA or production release is claimed.
