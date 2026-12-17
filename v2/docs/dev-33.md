# VerizonX v2 · dev.33

[Matrix](../FEATURE-MATRIX.md) · [Roadmap](../ROADMAP.md) · [Previous](dev-32.md)

## Gateway reporting keys

Fleet registration returns a secret once. The controller stores a pending digest in the additive schema-9 site_enrollment table and an unrelated digest in sites. Pending credentials cannot publish heartbeats. Transfer the key privately to the intended sender. Independently compute SHA-256 over the exact key bytes without a trailing newline there, then enter the first 24 hexadecimal characters in Fleet. The controller checks the site, digest prefix, revocation state and 15-minute issuance window in the write transaction. An expired key must be rotated.

Rotation invalidates the existing credential immediately, resets the heartbeat sequence and displayed telemetry, and starts another approval window. Removal revokes access and drops pending enrollment. Previously registered keys remain active as Legacy until rotated or revoked. Approval is for a reporting credential, not a hardware identity. It does not grant configuration or firmware access. Automatic sender enrollment and multi-site rollout remain open.

## Operations

- Audit → Follow activity refreshes the first page every five seconds for audit filters ending today (Manila). Hidden tabs skip requests. Changes to filters or pages, request errors and date rollover stop following. This reads the activity archive, not raw system logs.
- System → Download redacted diagnostics includes aggregate network status, lease count, backup and queued update counts, and station and pending gateway counts. No individual lease, site, backup filename or credential is included.

## Validation

- Rust: 63 all-feature and 60 default tests passed; Clippy passed with warnings denied. Fleet tests cover mismatched, expired and duplicate approval, reinitialization, replay, key scope, rotation and revocation.
- Disconnected QEMU test binaries: 63/63 each on i686 and x86_64. See artifacts/dev.33/recheck32.log and recheck64.log. Base firmware unchanged.
- TypeScript/Vite and mocked Chromium passed at 320, 360, 768 and 1280 px. The browser checked fingerprint rejection and submission, live controls and diagnostic download shape. Polling was observed at 320 px. The final UI build followed the guest test build. The local Rust rerun also exercised the HTTP router for owner-only enrollment and approval, pending rejection, accepted reports and replay rejection. Those extra assertions were added after the guest runs.
- Both signed lab application bundles passed offline signature, schema, architecture, tampering and replay checks. These are not bootable images or a live OTA trial. The dev.29 endurance run is separate and cannot qualify dev.33.
