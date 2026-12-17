# VerizonX v2 roadmap

[dev.60 · Appliance integration and native ESP32](docs/dev-60.md) · VM builds only. UEFI and Xtensa tested. [Radio VM and test boundaries](docs/dev-60-vm.md). [HTTPS and A/B qualification](docs/dev-60-qualification.md). [dev.61 · Standard WiFi images and migration](docs/dev-61.md). No hardware or endurance qualification.

[Feature matrix](FEATURE-MATRIX.md) · [Phase 18](docs/phase-18.md)

Phase 19 customer operations passed the [two-boot VM fixture](docs/phase-19.md); full network qualification is open. [Phase 20](docs/phase-20.md) implements hybrid time/data rates and coin rewards in the VM lab. [Phases 21–32](docs/phases-21-32.md) now have implementation or qualification work in dev.21. The gates below remain requirements, not claims of completion. All runtime testing remains VM-only. Phase 18 endurance and physical qualification remain open. P0 gaps block release regardless of phase.

[dev.24 · Filtered exports, active-session grants, rate resets and test evidence](docs/dev-24.md). [dev.22 · Operations and qualification](docs/dev-22.md) adds traffic sampling, transaction filters, portal visibility, offline catalog and VM-only power controls. [dev.25–28](docs/dev-27.md) adds staged network rules, scheduling, configurable coin handling, retention paused-time voucher conversion, infrastructure labels and per-device grant history. [dev.29](docs/dev-29.md) adds profile groups, session expiry, pause overrides, reusable banner layouts and tones. The dev.28 signed app passed the x86_64 two-boot test. The separate dev.29 endurance run needs a verified completion log. **P0 gates:** verify UDP exceptions and denied IP/port forwarding after reboot, test concurrent countdown and outage behavior, and verify time correction across persistent appliance restarts. Remaining P0 rows still need acceptance tests.

**Endurance hold:** The prior discontinuous dev.29 run was stopped by request at probe pair 2,100. Do not launch endurance runs until the feature scope is complete. Short functional tests remain separate.

[dev.54–57](docs/dev-54-57.md) introduce independent session limits, configurable coin channels, validated BIOS firmware trials, HTTPS update discovery, site preferences and per-network themes. The follow-up VM tests include automatic port rollback, three tagged interfaces, a guarded guest clock action and read-only local activity inference. [dev.59](docs/dev-59.md) adds the remaining nine VM scenarios. The network runners and station instruction runtime are separate from a deployable appliance image. Native satellite firmware, sustained network supervision, real hardware and production qualification are not certified by the VM checks. No endurance until all groups are delivered.

[dev.51–53](docs/dev-51-53.md) cover owner recovery, reader approvals, static VM uplinks and initial MCP and rollout controls. Follow-up trials cover routed rollback, session limits, tagged DHCP isolation and traffic contention. Full-image testing of the latest application is still a separate release gate.

[dev.49–50](docs/dev-49-50.md) add operator permissions, sign-in limits, system logs, gateway requests and scoped pool delivery. Routed rollback, forgotten-password recovery and remote policy application still need work.

[dev.47–48](docs/dev-47-48.md) scope points to stations, add a scheduled outage policy, verify metered idle detection, and extend layout, media and resolver settings. Service profiles match protocol and port only.

[dev.46](docs/dev-46.md) adds owner-only hotspot neighbor diagnostics and kernel release reporting. Network claims remain limited to the validated fixture scope.

[dev.44–45](docs/dev-44-45.md) add lifecycle history, stored-credit voids, fixed-start vouchers and CSV reprints. VLAN reservations and queue processing have targeted coverage. VLAN provisioning and contention measurements remain separate.

[dev.43](docs/dev-43.md) adds tier and session speed limits, saved deposit terms, shared voucher seats and pool exemptions. Measure competing traffic separately before closing N-09.

[dev.41–42](docs/dev-41-42.md) add the searchable customer directory, lease continuity checks, complete active-recipient grants, named rate sets, serial selection, shared print templates, encrypted exports and portal-only rollback. The signed offline release index is not an online update service. Keep the endurance hold until all feature groups are implemented.

[dev.40](docs/dev-40.md) verifies station pulse mapping and telemetry, portal logo and post-payment navigation, subscriber overrides, reporting scopes and signed report-card permissions. Next gates include physical reader compatibility, live shaping and traffic filters, and installed firmware recovery. Do not run endurance yet.

[dev.39](docs/dev-39.md) adds configurable pulse mapping, fixes payment deadlines and verifies owner, voucher and customer workflows on both architectures. Physical reader qualification and installed firmware rollback remain separate gates.

[dev.38](docs/dev-38.md) separates manual grants from sales and adds per-device session archives and compact navigation. [dev.35–37](docs/dev-35-37.md) cover station selection, lease identity, automatic pauses, voucher recovery and portal identity.

[dev.34](docs/dev-34.md) adds owner security controls, activity filters, retention, safe bulk cleanup, revenue and resource panels, interface history and device billing graphs.

[dev.33](docs/dev-33.md) adds manual gateway key approval and rotation, live activity refresh and aggregate diagnostics. Machine-bound enrollment, sender integration and system log retention remain open.

[dev.32](docs/dev-32.md) adds voucher face values, alphabet selection, restricted print layouts and a clock-aware soak log checker. [dev.31](docs/dev-31.md) covers VLAN inventory, station-specific branding, port presets and CAKE queue staging. These require further network qualification. [dev.30](docs/dev-30.md) adds full-range sales summaries, station-specific prices and collection closeout, audited points and top-up validity. **Endurance gate:** dev.29 has a wall-clock discrepancy between checks 360 and 420. Keep its diagnostic evidence separate from an uninterrupted run. Future runs compare wall and monotonic time.

| Phase | Area | Scope | Acceptance gate |
|---|---|---|---|
| 19 | Customer management | Merge paused time, minute additions and deductions, DHCP address continuity, device timeline and bans | Recover from reboot; reject stale revisions, duplicate transfers and banned traffic |
| 20 | Prices and rewards | Time and data rates, validity, pause rules, promotions, points and optional WiFi prizes | Reconcile credit, expiry and reward redemption across clock changes |
| 21 | Vouchers | Batch lifecycle, QR, print layouts and imports | Race two redemptions and verify one succeeds |
| 22 | Sub-Vendo | Pairing, remote coin readers, pricing and split collections | Replay station events and isolate an offline station |
| 23 | Traffic policy | Shared limits, priority and CAKE | Measure throughput and latency under contention |
| 24 | Portal Studio | Preview, themes, announcements, assets and safe customization | Test small screens, invalid assets and revert |
| 25 | Administration | Roles, sellers, account security and trusted machines | Deny out-of-role operations and audit revocation |
| 26 | Reporting | Dashboard, sales, expenses, corrections, exports | Reconcile Manila date boundaries against receipts |
| 27 | Networking | Multi-WAN, DNS, diagnostics, access filtering and bridges | Fail over without leaking unpaid access |
| 28 | Automation and maintenance | Scheduling, retention, recovery, notifications and signed OTA | Interrupt updates and restore backups with old data |
| 29 | Fleet | Central monitoring, remote operations and bulk updates | Simulate partial rollout and isolated tenants |
| 30 | Extensions | Signed marketplace, plugin permissions and optional AI/MCP | Revoke keys and verify read-only boundaries |
| 31 | Hardware qualification | Coin hardware, storage, power, BIOS/UEFI and drivers | VM fixtures now; physical checks require explicit authorization |
| 32 | Release gates | Security, endurance, recovery and stable release | 24 hours recorded, 100+ distinct network identities, restore and rollback on each target |
