//! Offline recovery only. Keep the complete old installation for rollback.
use super::*;
use std::io;
const ACTIVE: &str = ".verizonx-v2-lab";

fn swap(home: &std::path::Path, from: &str, to: &str) -> io::Result<()> {
    let src = home.join(from);
    let dst = home.join(to);
    if !src.symlink_metadata()?.is_dir() || dst.try_exists()? {
        return Err(io::Error::other("invalid recovery state"));
    }
    let db = src.join("lab-v2.sqlite3");
    if !db.symlink_metadata()?.is_file() {
        return Err(io::Error::other("no database"));
    }
    let lock = fs::File::open(src.join("gateway.lock"))?;
    lock.try_lock().map_err(io::Error::other)?;
    let c = Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(io::Error::other)?;
    let busy: bool = c
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL)",
            [],
            |r| r.get(0),
        )
        .map_err(io::Error::other)?;
    if busy {
        return Err(io::Error::other("active transaction"));
    }
    c.execute_batch("PRAGMA foreign_keys=ON;DELETE FROM logins;")
        .map_err(io::Error::other)?;
    drop(c);
    fs::rename(src, dst)?;
    fs::File::open(home)?.sync_all()
}

pub fn maintenance(home: &std::path::Path, op: &str) -> io::Result<()> {
    match op {
        "restore-upload" => restore_uploaded(home),
        "factory-reset" => swap(home, ACTIVE, "previous"),
        "recover" => {
            if home.join(ACTIVE).exists() {
                if !home.join("previous").join("lab-v2.sqlite3").is_file() {
                    return Err(io::Error::other("no rollback"));
                }
                swap(home, ACTIVE, "after-reset")?;
                if let Err(e) = swap(home, "previous", ACTIVE) {
                    if !home.join(ACTIVE).exists() {
                        swap(home, "after-reset", ACTIVE)?;
                    }
                    return Err(e);
                }
                Ok(())
            } else {
                swap(home, "previous", ACTIVE)
            }
        }
        _ => Err(io::Error::other("expected factory-reset or recover")),
    }
}

pub fn restore_uploaded(home: &std::path::Path) -> io::Result<()> {
    let dir = home.join(ACTIVE);
    let pending = home.join("pending-restore");
    if !pending.symlink_metadata()?.is_file() || home.join("before-restore").exists() {
        return Err(io::Error::other("invalid restore state"));
    }
    let snapshot =
        Connection::open_with_flags(&pending, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(io::Error::other)?;
    snapshot
        .execute_batch("PRAGMA trusted_schema=OFF")
        .map_err(io::Error::other)?;
    controls::verify(&snapshot).map_err(|_| io::Error::other("invalid snapshot"))?;
    drop(snapshot);
    swap(home, ACTIVE, "before-restore")?;
    let stage = home.join(random_id());
    let result = (|| {
        fs::create_dir(&stage)?;
        use std::os::unix::fs::{PermissionsExt, chown};
        fs::set_permissions(&stage, fs::Permissions::from_mode(0o700))?;
        for name in ["ports.conf", "dhcp.conf"] {
            let old = home.join("before-restore").join(name);
            if old.is_file() {
                fs::copy(old, stage.join(name))?;
                chown(stage.join(name), Some(65534), Some(65534))?;
            }
        }
        fs::copy(&pending, stage.join("lab-v2.sqlite3"))?;
        chown(stage.join("lab-v2.sqlite3"), Some(65534), Some(65534))?;
        chown(&stage, Some(65534), Some(65534))?;
        fs::rename(&stage, &dir)
    })();
    if result.is_err() {
        fs::rename(home.join("before-restore"), &dir)?;
    }
    result?;
    fs::remove_file(pending)?;
    fs::File::open(home)?.sync_all()
}
