# Eee PC · Built-in GitHub OTA

For the new full-system layout, see [Eee A/B test images and rollback](eee-ab.md). The earlier RC below is single-slot.

Use the **ota-rc** BIOS image and SHA256SUMS-OTA, not the earlier RC. Devices
already running the previous non-OTA build need a one-time migration. Writing
any whole-disk image erases its target. Keep the original disk and an exported
backup; do not overwrite an operating installation. No automatic first migration
from non-OTA firmware is included.

## Operator

1. Enroll an owner using the [isolated setup procedure](eee-1000ha.md). Check
   WAN, DNS, free storage, and the clock. Export a backup off-device.
2. In the HTTPS admin panel, open **System → Updates → Check and stage update**.
   This only stages a release. It does not take paying customers offline.
3. Restart during a maintenance window with no coins in progress. Do not
   interrupt power during the trial. Check the active sequence, update history,
   owner sign-in, balances, rates, vouchers, sales, reader settings and portal.
   If a trial fails, release a corrected build with a higher sequence.

## Boundaries and recovery

The integrated client reads only
`https://github.com/evorajhonj/VerizonX/releases/latest/download/VerizonX-v2-eee-i686.vxu`.
Use a public stable release with a v-prefixed tag. Redirects are limited to this
repository's release path and the GitHub release asset CDN. No GitHub token or
separate web server. No disk images or manual uploads for this OTA path.

The base supervisor and network helper stay on the immutable image. The signed
i686 app includes the gateway, portal and admin assets. It does not update the
kernel, bootloader, drivers, root service, signing key or supervisor. Accept only
schema 9 releases compatible with both the previous application and base helper.
A valid signature proves publisher identity, not absence of data bugs. Never sign
a build with destructive migrations. The same persistent data directory remains
in use across app versions; the updater does not reset customer records or
restore an outdated backup over new transactions.

Before a trial, the supervisor makes a local full SQLite snapshot at
`/etc/verizonx/before-update.sqlite3` (sensitive; replaced at next trial).
It checks the candidate against a copy and rejects schema changes. The old
slot remains selected until 15 consecutive local bootstrap and portal listener
checks pass. Failed startup or an interrupted uncommitted trial returns to the
prior selection. Failure to start the active app on subsequent boots also
tries the previous verified slot, then the base. This is not detection of
every business logic defect. Keep off-device backups. Changes in browser
sessions or a requirement to sign in again are not evidence of account loss.

## Publisher (WSL, v2 root)

Keep the private Ed25519 key outside Git, with a secure offline backup. The
public key in artifacts/eee/ota.pub must match the deployed image. Do not
regenerate it per build. Build admin assets before compiling the appliance
binary. Stage the new i686 appliance binary in the same build directory used
by tools/build-eee.sh. Use the highest ever distributed sequence as floor;
never reuse a sequence after a rollback.

```sh
# Example only, after building and qualifying a NEW release:
python3 -B tools/sign_eee.py 62 --floor 61
```

Attach only the verified .vxu from artifacts/eee/releases/62/ to the new
stable GitHub release. Do not attach keys, diagnostics, snapshots or databases.
No automatic publishing. Verify on a spare unit before deploying to customers.
