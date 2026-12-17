# VerizonX v2 dev.22 · operations and qualification

[Feature matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md)

The lab uses schema **9**. Migration 009 preserves the previous portal settings and makes all three visibility flags true for existing installations. Snapshots from schemas 5–9 are accepted for offline validation. Older app launchers expecting schema 8 cannot directly accept these packages. Do not sideload into a live system or assume restoring an executable downgrades its data. This is an isolated lab build, not a v1 migration or production release.

## Reporting contract

`POST /api/v2/insights` requires the signed-in owner, the same-origin management listener and the normal JSON request guard. The sales-only account retains its restricted aggregate endpoint. Example for 15 December 2026 in Manila:

```json
{"start":1797264000000,"end":1797350400000,"client":0,"station":0,"kind":"Sale","channel":"","status":"","search":"","page":0}
```

- Time range is half-open in Unix milliseconds. The browser includes both selected calendar dates in Asia/Manila. Maximum period: 366 days. Search is literal and parameterized. Empty filters and zero IDs mean any. Audit entries require the explicit Audit kind.
- The server returns 100 rows per page and count, gross cents and sale count over the filtered set. Only settled receipts are revenue. Deposits track stored and applied value; attempts track empty, saved or interrupted insertions. Neither is counted again. Voucher issue, redemption and audit events are separate views. Ticket expiry is the voucher deadline, not a reconstructed customer session expiry.
- The page CSV uses ISO UTC timestamps, integer cents and a spreadsheet formula guard. It does **not** include the full result when there are multiple pages. Reset period changes only the browser filters. Row references are local display references, not bearer tokens or portable accounting IDs.
- Live graphs show RX and TX from selected Linux interfaces over the latest 60 browser samples. Counters reset on a detected interruption or decrease. No telemetry is sent off-device. Machine model and thermal zone are optional. Diagnostic JSON is generated from a short allowlist, without portal names, keys, addresses, customer records, logs or receipts.

## Portal and stations

Settings → Visible on portal controls rate visibility, coin purchase entry and voucher entry independently. Hiding the purchase button does not strand an existing lease or saved coins. These are presentation controls, not server access rules. Device details remain visible. Up to eight browser-local brand, notice and accent presets can be loaded into a draft. Saving a preset does not change the active gateway. Presets are not in gateway snapshots.

The selector disables busy or offline stations. The ledger rejects selection of another customer's occupied station and checks paired reader freshness again at reservation. A reboot clears the heartbeat. Throttling applies to the customer who submitted incorrect vouchers; a different customer is not blocked.

## VM power and update boundaries

Power requires owner authorization, an exact REBOOT or SHUTDOWN confirmation, a VM build and fixture, and no open coin lease. The gateway signals the disposable guest's policy process. The policy process checks the connecting UID, virtual disk marker and currently active VM interfaces. It cannot receive arbitrary command text. An acknowledgement means acceptance, not successful boot. A pending next-boot DHCP profile must not prevent the current guest from rebooting.

System shows the application slot and signed pending package headers. Header verification is distinct from payload verification. Run the offline verifier against a separately trusted public key, not an untrusted copy supplied by an update source:

```sh
python3 -B tools/verify_update.py x86_64-ui.vxu trusted.pem x86_64 21
python3 -B tools/test_update_bundle.py artifacts/dev.22-final trusted.pem
```

Both architectures use sequence 22 in the lab. Reject mismatched architecture, changed payload, bad signature or a non-increasing sequence. No online release feed, channel rollout or unattended production reboot is implied.

## Signed report catalog

This optional offline tool works with a weekly CSV, not with the live sales database. The catalog is a signed JSON document with product `VerizonX-report-v1`, a monotonically increasing integer generation and up to 32 cards. Each listing contains title, integer version, the exact UTF-8 card JSON string and its hex-encoded signature. The catalog uses a detached binary .sig sidecar. See the ephemeral key fixture in `tools/test_sales_mcp.py`.

```sh
python3 -B tools/report_catalog.py library catalog.json trust.pem list
python3 -B tools/report_catalog.py library catalog.json trust.pem install vx_margin
python3 -B tools/report_catalog.py library catalog.json trust.pem enable vx_margin
python3 -B tools/sales_mcp.py revenue.csv --library library --catalog catalog.json --trust trust.pem
```

Install and update leave tools disabled until explicitly enabled. A new catalog that omits an installed tool or changes its version stops loading it on the **next process start**. Restart the stdio process after enable, disable, update or remove. Removal preserves only the library's anti-rollback state for the entry. It does not delete the export. This is not a marketplace for arbitrary plugins, a hosted service or AI control over WiFi.

## Evidence

- Rust: 42 tests with all features, 40 with defaults, Clippy warnings denied. Coverage includes wrong-station rejection, power guard, throttling expiry, voucher scope and filtered receipt reconciliation.
- Offline Chromium fixtures: 320, 360, 768 and 1280 px. Includes hidden portal items, device details, disabled station options, browser theme controls, filter reset, redacted JSON download and power confirmation.
- Offline tool fixtures: package inspection on i686 and x86_64, catalog activation and removal, tamper and rollback rejection, isolated qualification runner tests.
- The current i686 application was cross-compiled and package-checked. The current i686 firmware has not passed a guest boot. Never substitute a prior milestone's VM run for this revision.
