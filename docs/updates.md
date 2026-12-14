# VerizonX · application patch v1.0.1

**Scope:** initialized v1.0.0 VerizonX appliances with the stock service, database path and port 100. This is a local console update, not an HTTP upload, disk image, kernel update or driver upgrade. It does not require internet on the appliance.

| Running kernel (`uname -m`) | Release asset |
| --- | --- |
| `x86_64` | `VerizonX-v1.0.1-x86-64.tar.gz` |
| `i686` (SSE2) | `VerizonX-v1.0.1-x86-32.tar.gz` |

BIOS and UEFI use the same package for a given kernel. A 64-bit CPU running 32-bit Linux requires the 32-bit package.

## Maintenance contract

- Finish coin collection, disconnect public clients and keep the coin acceptor idle. The old service cannot drain pending pulses during a console update. Take a separate off-device database backup under **Backup & restore** before starting. That download excludes the admin account and network files.
- Use stable power. Reserve space on the writable overlay for two application binaries, a complete database and WAL copy, configuration files and SQLite working space. Extract outside the application directory. Keep enough RAM free if using `/tmp`.
- Only the executable at `/opt/veritonfi/veritonfi` is replaced. The live database, admin credentials, settings, vouchers, sales, sessions, logs, network configuration and uploads stay in place. No schema migration is required. Active timers can continue to expire. Admin cookies, in-memory cooldowns and open connections are not preserved.

## Local application

Download the archive from [GitHub Releases](https://github.com/evorajhonj/VerizonX/releases/tag/v1.0.1) and transfer it to the device using trusted media. Verify the archive SHA-256 **before** extraction against the digest shown on the trusted release page. A checksum inside an archive does not authenticate its origin.

Console shell (option **s**), from a writable directory containing the archive. Example for x86-64:

```sh
uname -m
df -k /opt/veritonfi
sha256sum VerizonX-v1.0.1-x86-64.tar.gz
```

Only after the digest matches, in a fresh directory:

```sh
tar -xzf VerizonX-v1.0.1-x86-64.tar.gz &&
sh VerizonX-v1.0.1-x86-64/update.sh --apply
```

The updater verifies and stages the executable, saves the previous binary, stops the service and copies persistent state into a private `/opt/veritonfi/backup.XXXXXX` directory. It includes the SQLite WAL if present and checks the snapshot before switching executables. It restarts the service and checks both the login form and customer portal on loopback. Confirm the version under **Backup & restore**, then verify the previous account, balances, rates and recent sales before reopening the hotspot.

## Recovery

On a normal startup-check failure the updater attempts to restore the previous executable and restart the service. It never overwrites the live database with an older snapshot. Power loss or a forced kill can interrupt recovery. For manual binary rollback, use the exact recovery directory printed by the updater in place of the placeholder:

```sh
cd /opt/veritonfi || exit 1
save=backup.XXXXXX
test -x "$save/previous" &&
cp "$save/previous" .rollback &&
chmod 755 .rollback &&
/etc/init.d/veritonfi stop &&
mv -f .rollback veritonfi &&
/etc/init.d/veritonfi start
```

Backups contain sensitive account and financial data. Keep them private. Do not restore an old database automatically: this could erase sales recorded since the snapshot. If verification fails, leave the hotspot offline and retain both copies.

## Build

From a clean source checkout with Go and Python 3.10+, run `python release/package.py`. Each architecture archive includes its program, local updater, version, checksum, notices and dependency licenses. The output directory is `output/v1.0.1/`.
