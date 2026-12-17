# dev.39 — Coin calibration and payment windows

The main serial reader maps a burst of 1–32 pulses to ₱1, ₱5 or ₱10. A zero disables a denomination. Enabled counts must be unique and at least one must remain enabled. Preview does not submit a payment. The gateway rejects stale edits and changes during a main-slot reservation or unresolved burst.

The additive schema-9 pulse_mapping table affects only the main reader. Reader last_count reports raw pulses; batches.pulses still holds normalized pesos. Remote and simulated deposits do not pass through this mapping.

A payment now keeps the later of the current deadline and the post-coin extension, capped at 120 seconds from reservation. Previously, a 10-second extension could cut a fresh 60-second window short. The portal measures snapshot age from request start and blocks stale completion, cancellation and new reservations until refreshed.

## Verification

- Rust: 70 default tests and 74 all-feature tests passed. Clippy passed with warnings denied.
- Disconnected QEMU BIOS guests: 74/74 passed separately on i686 and x86_64. The test executable ran on the existing lab base, not an installed firmware update.
- WSL2 loopback: both release binaries passed each scenario below using disposable state. No physical serial device or network interface was activated.
- Admin build and four browser checks passed with mocked APIs at 320, 360, 768 and 1280 px. Cases included offline recovery, competing reservations and saved credit.
- Signed lab packages passed offline signature, schema, architecture, tampering and replay checks on both targets. Installation, rollback and power-loss recovery are not covered by these checks.

| Probe under tools/ | Scenario |
| --- | --- |
| account_smoke.py | Activation, sign-in history, credential rotation, other-session revocation and restart |
| serial_smoke.py | Virtual PTY, invalid bursts, two settlements, two-pulse ₱5 mapping, protected edits and disconnect |
| claim_smoke.py | Quiet claim, competing buyer, low-time rule, deposit across clean restart and completion replay |
| session_smoke.py | Pause, adjustment, resume, limits, ban, restart, unblock, end and sales accounting |
| operator_smoke.py | Resources, portal publication, atomic voucher import, retirement and paused validity |

Run each probe with Python 3 and the absolute path to a disposable Linux lab binary as its only argument. Logs are local under artifacts/dev.39. No endurance run is authorized until feature completion.
