# WiFi modules and centralized operations

[Scope](features.md) · [Station model](subvendo.md) · [Package lifecycle](firmware-ota.md)

All requested families belong to v2. Optional means the site owner can turn a module off, not that it is removed from the plan. Core coin and voucher sales work without a controller, catalog, AI service or vendor account.

| Menu | Operator workflow | Boundary and acceptance |
| --- | --- | --- |
| Central management → Gateways | Host a separate owner-managed controller, approve a gateway, view sync status, select a policy revision and compare results by site. | A gateway owns its ledger and runs offline. Never pool cash across sites implicitly. Reject stale policy revisions and reconcile signed summaries after reconnect. |
| System → Machine trust | Confirm gateway identity locally before enrollment. Inspect identity, approval, last seen and revoked status. | Revocation stops future sync. Recovery requires renewed owner approval. Trust never substitutes for human permissions or package signatures. |
| Sub-Vendo → Stations | Enroll LAN and wireless readers, including an independently developed ESP32 profile. Configure signal options, rates, location and seller; inspect collection totals and stage batch OTA. | A station is a reader under one gateway, not a gateway. Qualify two concurrent local/remote customers and offline recovery separately from controller sync. |
| Extensions → Installed modules | List active version, compatibility, permissions, resource use and dependencies; enable, disable or roll back. | Core billing cannot depend on a module. Use typed Rust module contracts; no untrusted libraries loaded into the payment process. |
| Extensions → Marketplace | Search a signed WiFi-only catalog, inspect permissions, install, update, remove or retain module data. | Start with verified first-party packages and declarative assets. Executable extensions require separate process isolation, explicit capabilities and resource limits. Reject unsupported packages before download. No vendor license check. |
| Extensions → AI & MCP | Owner enables a read-only MCP service, chooses reporting scopes, creates labeled expiring credentials and reviews and revokes access. | Expose aggregate sales and health only. No customer identifiers, SQL, shell, refunds, grants, configuration or update tools. No cloud model or local inference required on a netbook. A separately chosen client may summarize approved data. |
| Rates & passes → Points / Spin wheel | Define purchase rewards, prize weights, WiFi-only awards, eligibility, daily caps and history. | Default off. No cash prizes or paid spins. Require local review before enablement. Record a grant once per qualifying event; retries cannot award twice. Exclude rewards from cash revenue. |
| Portal → Appearance | Edit constrained HTML and CSS, preview on phone and desktop, discard or publish; assign variants by network. | Sandbox previews, sanitize on the server, block scripts and remote resources. Keep required payment and identity controls intact. Apply the same restrictions to voucher print layouts. |
| System → General | Schedule approved maintenance actions, automatic backups and reboots with site-timezone previews. | Expose a bounded cron-style editor, not a shell. Defer disruptive work while a payment is active. |

## Resource profiles

On a small 32-bit unit keep the controller and AI client off-device. Bound log retention, telemetry history and event queues. A catalog outage must not block local login or sales. Publish CPU, RAM and disk limits per package, and test peak memory during staged updates. For every optional module, test enable, restart, offline operation, revocation and removal without changing the core ledger.
