//! Signed application trial slots. The root network helper is never replaced.
use super::*;
use ring::signature::{ED25519, UnparsedPublicKey};
use std::os::unix::{fs::PermissionsExt, process::CommandExt};
use std::{
    io,
    io::{Read, Write},
    net::TcpStream,
    path::Path as Disk,
    process::{Child, Command},
};
#[path = "ab.rs"]
pub mod ab;
#[path = "github.rs"]
pub mod github;
fn bad() -> io::Error {
    io::Error::other("invalid application update")
}
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    arch: String,
    product: String,
    schema: u32,
    sequence: u64,
    sha256: String,
    size: usize,
    target: String,
}
fn verify<'a>(key: &[u8], bytes: &'a [u8], floor: u64) -> io::Result<(u64, &'a [u8])> {
    use sha2::Digest;
    let (sig, rest) = bytes.split_at_checked(64).ok_or_else(bad)?;
    let n = rest
        .iter()
        .take(2048)
        .position(|b| *b == b'\n')
        .ok_or_else(bad)?;
    let (raw, elf) = rest.split_at(n + 1);
    UnparsedPublicKey::new(&ED25519, key)
        .verify(raw, sig)
        .map_err(|_| bad())?;
    let m: Manifest = serde_json::from_slice(raw)?;
    let (arch, class, machine) = if cfg!(target_arch = "x86_64") {
        ("x86_64", 2, 62)
    } else {
        ("i686", 1, 3)
    };
    if m.arch != arch
        || m.product != "VerizonX-v2"
        || m.target != "app"
        || m.schema != 9
        || m.sequence <= floor
        || elf.len() != m.size
        || elf.len() < 64
        || elf[..4] != *b"\x7fELF"
        || elf[4] != class
        || elf[5] != 1
        || elf[18..20] != [machine, 0]
        || m.sha256 != format!("{:x}", sha2::Sha256::digest(elf))
    {
        return Err(bad());
    }
    Ok((m.sequence, elf))
}
fn state(home: &Disk) -> io::Result<(u64, u64)> {
    match fs::read(home.join("slots.json")) {
        Ok(b) => Ok(serde_json::from_slice(&b)?),
        Err(e) if e.kind() == io::ErrorKind::NotFound => {
            Ok((if cfg!(feature = "appliance") { 61 } else { 16 }, 0))
        }
        Err(e) => Err(e),
    }
}
fn record(home: &Disk, floor: u64, active: u64) -> io::Result<()> {
    snapshots::atomic(
        &home.join("slots.json"),
        &serde_json::to_vec(&(floor, active))?,
    )
}
#[derive(serde::Serialize, serde::Deserialize)]
struct UpdateEvent {
    at: u64,
    target: String,
    sequence: u64,
    event: String,
    bytes: usize,
}
fn history(home: &Disk) -> Vec<UpdateEvent> {
    let path = home.join("update-history.json");
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= 32768) {
        return vec![];
    }
    fs::read(path)
        .ok()
        .and_then(|v| serde_json::from_slice(&v).ok())
        .unwrap_or_default()
}
fn note(home: &Disk, target: &str, sequence: u64, event: &str, bytes: usize) {
    let mut rows = history(home);
    let at = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    rows.insert(
        0,
        UpdateEvent {
            at,
            target: target.into(),
            sequence,
            event: event.into(),
            bytes,
        },
    );
    rows.truncate(64);
    if let Ok(raw) = serde_json::to_vec(&rows) {
        let _ = snapshots::atomic(&home.join("update-history.json"), &raw);
    }
}
#[test]
fn upgrade_history_is_bounded_and_newest_first() {
    let dir = tempfile::tempdir().unwrap();
    for seq in 1..=65 {
        note(dir.path(), "app", seq, "staged", 100)
    }
    note(dir.path(), "app", 65, "rolled back", 100);
    let entries = history(dir.path());
    assert_eq!(entries.len(), 64);
    assert_eq!(entries[0].event, "rolled back");
    assert_eq!(entries[63].sequence, 3);
}
pub fn queue(home: &Disk, bytes: &[u8]) -> io::Result<()> {
    if !vm_disk::fixture() {
        return Err(bad());
    }
    let (seq, _) = verify(&fs::read("/etc/vx-update.pub")?, bytes, state(home)?.0)?;
    snapshots::atomic(&home.join("pending.vxu"), bytes)?;
    note(home, "app", seq, "staged", bytes.len());
    Ok(())
}
fn healthy() -> bool {
    let timeout = Duration::from_secs(2);
    let Ok(mut s) = TcpStream::connect_timeout(&"127.0.0.1:8788".parse().unwrap(), timeout) else {
        return false;
    };
    let _ = s.set_read_timeout(Some(timeout));
    let mut out = String::new();
    s.write_all(b"GET /api/v2/bootstrap HTTP/1.0\r\nHost: 127.0.0.1:8788\r\n\r\n")
        .is_ok()
        && s.take(4096).read_to_string(&mut out).is_ok()
        && out.contains(" 200 ")
        && out.contains("configured")
}
fn spawn(path: &Disk) -> io::Result<Child> {
    let mut cmd = Command::new(path);
    // SAFETY: only an async-signal-safe Linux prctl syscall runs before exec.
    unsafe {
        cmd.pre_exec(|| {
            if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(())
        });
    }
    cmd.spawn()
}
fn boot(home: &Disk, seq: u64, key: &[u8]) -> io::Result<Child> {
    if seq == 0 {
        return spawn(Disk::new("/usr/bin/verizonx-gateway"));
    }
    let bundle = fs::read(home.join(format!("slot-{seq}")))?;
    let (v, elf) = verify(key, &bundle, 0)?;
    if seq != v {
        return Err(bad());
    }
    let exe = home.join("app-trial");
    snapshots::atomic(&exe, elf)?;
    fs::set_permissions(&exe, fs::Permissions::from_mode(0o700))?;
    spawn(&exe)
}
fn trial(home: &Disk, key: &[u8], mut probe: impl FnMut() -> bool) -> io::Result<Option<Child>> {
    let pending = home.join("pending.vxu");
    if !pending.try_exists()? {
        return Ok(None);
    }
    let (floor, old) = state(home)?;
    let data = fs::read(&pending)?;
    let (seq, _) = verify(key, &data, floor)?;
    let slot = home.join(format!("slot-{seq}"));
    fs::rename(pending, &slot)?;
    record(home, seq, old)?;
    note(home, "app", seq, "trial", data.len());
    if let Ok(mut c) = boot(home, seq, key) {
        for _ in 0..45 {
            std::thread::sleep(Duration::from_secs(1));
            if !matches!(c.try_wait(), Ok(None)) {
                break;
            }
            if probe() {
                if record(home, seq, seq).is_ok() {
                    note(home, "app", seq, "activated", data.len());
                    return Ok(Some(c));
                }
                break;
            }
        }
        let _ = c.kill();
        let _ = c.wait();
    }
    note(home, "app", seq, "rolled back", data.len());
    fs::remove_file(slot)?;
    Ok(None)
}
fn database(home: &Disk) -> PathBuf {
    home.join(".verizonx-v2-lab/lab-v2.sqlite3")
}
fn schema(path: &Disk) -> io::Result<Vec<(String, String)>> {
    let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
        .map_err(io::Error::other)?;
    controls::verify(&db).map_err(|_| bad())?;
    let mut stmt=db.prepare("SELECT name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type,name").map_err(io::Error::other)?;
    let rows = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(io::Error::other)?;
    rows.collect::<rusqlite::Result<Vec<_>>>()
        .map_err(io::Error::other)
}
pub fn preflight(home: &Disk) -> io::Result<()> {
    let before = schema(&database(home))?;
    drop(App::open(home.join(".verizonx-v2-lab")).map_err(|_| bad())?);
    if before != schema(&database(home))? {
        return Err(bad());
    }
    Ok(())
}
fn backup_and_check(home: &Disk, elf: &[u8]) -> io::Result<()> {
    let base = home.join("ota-check");
    if base.exists() {
        fs::remove_dir_all(&base)?;
    }
    fs::create_dir_all(base.join(".verizonx-v2-lab"))?;
    let source = database(home);
    let snapshot = home.join("before-update.sqlite3");
    let work = database(&base);
    let original = schema(&source)?;
    let db = Connection::open_with_flags(&source, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)
        .map_err(io::Error::other)?;
    db.execute("VACUUM INTO ?1", [work.to_str().ok_or_else(bad)?])
        .map_err(io::Error::other)?;
    drop(db);
    if schema(&work)? != original {
        return Err(bad());
    }
    fs::File::open(&work)?.sync_all()?;
    fs::rename(&work, &snapshot)?;
    fs::File::open(home)?.sync_all()?;
    fs::copy(&snapshot, &work)?;
    let exe = base.join("probe");
    snapshots::atomic(&exe, elf)?;
    fs::set_permissions(&exe, fs::Permissions::from_mode(0o700))?;
    let mut child = Command::new(&exe).arg("ota-preflight").arg(&base).spawn()?;
    let mut passed = false;
    for _ in 0..600 {
        if let Some(status) = child.try_wait()? {
            passed = status.success();
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    if !passed {
        let _ = child.kill();
        let _ = child.wait();
        return Err(bad());
    }
    if schema(&work)? != original {
        return Err(bad());
    }
    fs::remove_dir_all(base)
}

fn portal_ready() -> bool {
    let host = std::env::var("VX_PREFIX").unwrap_or_default();
    let end = std::env::var("VX_PORTAL").unwrap_or_default();
    let Ok(addr) = format!("{host}.{end}:8080").parse() else {
        return false;
    };
    TcpStream::connect_timeout(&addr, Duration::from_secs(2)).is_ok()
}
fn stable(child: &mut Child) -> bool {
    let mut good = 0;
    for _ in 0..60 {
        std::thread::sleep(Duration::from_secs(1));
        if !matches!(child.try_wait(), Ok(None)) {
            return false;
        }
        if healthy() && portal_ready() {
            good += 1
        } else {
            good = 0
        }
        if good >= 15 {
            return true;
        }
    }
    let _ = child.kill();
    let _ = child.wait();
    false
}

fn pending_trial(home: &Disk, key: &[u8]) -> io::Result<Option<Child>> {
    let (floor, active) = state(home)?;
    let pending = home.join("pending.vxu");
    if pending.exists() {
        let data = fs::read(&pending)?;
        if let Ok((seq, elf)) = verify(key, &data, floor) {
            let slot = home.join(format!("slot-{seq}"));
            // Until a healthy trial is committed the next boot always uses the old app.
            fs::rename(&pending, &slot)?;
            record(home, seq, active)?;
            note(home, "app", seq, "trial", data.len());
            if backup_and_check(home, elf).is_ok()
                && let Ok(mut child) = boot(home, seq, key)
            {
                if stable(&mut child)
                    && snapshots::atomic(&home.join("previous-slot"), &active.to_le_bytes()).is_ok()
                    && record(home, seq, seq).is_ok()
                {
                    note(home, "app", seq, "activated", data.len());
                    return Ok(Some(child));
                }
                let _ = child.kill();
                let _ = child.wait();
            }
            note(home, "app", seq, "rolled back", data.len());
            let _ = fs::remove_file(slot);
        } else {
            note(home, "app", 0, "rejected", data.len());
            fs::remove_file(pending)?;
        }
        let _ = fs::remove_dir_all(home.join("ota-check"));
    }
    Ok(None)
}

pub fn appliance_launch() -> io::Result<()> {
    if !vm_disk::appliance() {
        return Err(bad());
    }
    let home = Disk::new("/etc/verizonx");
    let key = fs::read("/rom/etc/vx-update.pub")?;
    if let Some(mut child) = pending_trial(home, &key)? {
        child.wait()?;
        return Err(bad());
    }
    let (floor, active) = state(home)?;
    let previous = fs::read(home.join("previous-slot"))
        .ok()
        .and_then(|b| b.try_into().ok())
        .map(u64::from_le_bytes)
        .filter(|v| *v < active)
        .unwrap_or(0);
    for entry in fs::read_dir(home)?.flatten() {
        if let Some(seq) = entry
            .file_name()
            .to_str()
            .and_then(|s| s.strip_prefix("slot-"))
            .and_then(|s| s.parse::<u64>().ok())
            && seq != active
            && seq != previous
        {
            let _ = fs::remove_file(entry.path());
        }
    }
    for seq in [active, previous, 0] {
        if let Ok(mut child) = boot(home, seq, &key) {
            if seq == 0 || stable(&mut child) {
                if seq != active {
                    record(home, floor, seq)?;
                    note(home, "app", active, "rolled back", 0);
                }
                child.wait()?;
                return Err(bad());
            }
        }
    }
    Err(bad())
}

pub fn launch() -> io::Result<()> {
    if !vm_disk::fixture() {
        return Err(bad());
    }
    let home = Disk::new("/etc/verizonx");
    let key = fs::read("/etc/vx-update.pub")?;
    let mut child = match trial(home, &key, healthy) {
        Ok(Some(child)) => child,
        _ => {
            let (_, active) = state(home)?;
            boot(home, active, &key).or_else(|_| boot(home, 0, &key))?
        }
    };
    child.wait()?;
    Err(io::Error::other("gateway stopped"))
}

pub fn exercise() -> io::Result<()> {
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use sha2::Digest;
    let home = PathBuf::from("/tmp").join(random_id());
    fs::create_dir(&home)?;
    let signing =
        Ed25519KeyPair::from_seed_unchecked(&rand::random::<[u8; 32]>()).map_err(|_| bad())?;
    let key = signing.public_key().as_ref();
    let elf = fs::read("/bin/busybox")?;
    let m = Manifest {
        arch: if cfg!(target_arch = "x86_64") {
            "x86_64"
        } else {
            "i686"
        }
        .into(),
        product: "VerizonX-v2".into(),
        schema: 9,
        sequence: 17,
        size: elf.len(),
        sha256: format!("{:x}", sha2::Sha256::digest(&elf)),
        target: "app".into(),
    };
    let mut raw = serde_json::to_vec(&m)?;
    raw.push(b'\n');
    let mut bundle = [signing.sign(&raw).as_ref(), &raw, &elf].concat();
    verify(key, &bundle, 16)?;
    if verify(key, &bundle, 17).is_ok() {
        return Err(bad());
    }
    bundle[0] ^= 1;
    if verify(key, &bundle, 16).is_ok() {
        return Err(bad());
    }
    bundle[0] ^= 1;
    snapshots::atomic(&home.join("pending.vxu"), &bundle)?;
    if trial(&home, key, || false)?.is_some() || state(&home)? != (17, 0) {
        return Err(bad());
    }
    println!("VX_SIGNED_ROLLBACK_OK");
    Ok(())
}

// Describe signed headers only; installation independently verifies the payload.
pub fn catalog() -> Value {
    let home = Disk::new("/etc/verizonx");
    if ab::enabled() {
        let active = fs::read_to_string("/rom/etc/vx-ab")
            .ok()
            .and_then(|n| n.trim().parse::<u64>().ok());
        let pending = if home.join("pending.vxb").exists() {
            json!([{"file":"pending.vxb","header":null}])
        } else {
            json!([])
        };
        return json!({"github":true,"ab":true,"history":history(home),"slots":[ab::floor().ok(),active],"pending":pending});
    }
    let mut list = Vec::new();
    let key = fs::read("/etc/vx-update.pub").unwrap_or_default();
    for file in ["pending.vxu", "pending.vxf"] {
        let path = home.join(file);
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let mut buf = Vec::new();
        let manifest = (|| {
            fs::File::open(&path)
                .ok()?
                .take(2112)
                .read_to_end(&mut buf)
                .ok()?;
            let (sig, body) = buf.split_at_checked(64)?;
            let raw = body.get(..=body.iter().position(|b| *b == b'\n')?)?;
            UnparsedPublicKey::new(&ED25519, &key)
                .verify(raw, sig)
                .ok()?;
            let m: Manifest = serde_json::from_slice(raw).ok()?;
            if m.product != "VerizonX-v2"
                || m.schema != 9
                || m.size as u64 + 64 + raw.len() as u64 != meta.len()
            {
                return None;
            }
            Some(m)
        })();
        list.push(json!({"file":file,"header":manifest}));
    }
    json!({"github":vm_disk::appliance(),"history":history(home),"slots":state(home).ok(),"pending":list})
}
pub fn firmware(home: &Disk, bytes: &[u8]) -> io::Result<()> {
    use sha2::Digest;
    if !vm_disk::fixture() || !Disk::new("/tmp/vx-state-mounted").exists() {
        return Err(bad());
    }
    let (sig, rest) = bytes.split_at_checked(64).ok_or_else(bad)?;
    let n = rest
        .iter()
        .take(2048)
        .position(|b| *b == b'\n')
        .ok_or_else(bad)?;
    let (raw, image) = rest.split_at(n + 1);
    let key = fs::read("/etc/vx-update.pub")?;
    UnparsedPublicKey::new(&ED25519, key)
        .verify(raw, sig)
        .map_err(|_| bad())?;
    let m: Manifest = serde_json::from_slice(raw)?;
    let arch = if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else {
        "i686"
    };
    let target = if Disk::new("/sys/firmware/efi").exists() {
        "firmware-uefi"
    } else {
        "firmware-bios"
    };
    if m.arch != arch
        || m.target != target
        || m.product != "VerizonX-v2"
        || m.schema != 9
        || m.sequence <= 17
        || !image.starts_with(&[31, 139])
        || m.size != image.len()
        || m.sha256 != format!("{:x}", sha2::Sha256::digest(image))
    {
        return Err(bad());
    }
    snapshots::atomic(&home.join("pending.vxf"), bytes)?;
    note(home, &m.target, m.sequence, "staged", bytes.len());
    Ok(())
}

#[cfg(test)]
mod physical_tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use sha2::Digest;

    fn signed(signer: &Ed25519KeyPair, elf: &[u8], seq: u64) -> Vec<u8> {
        let mut raw = serde_json::to_vec(&Manifest {
            product: "VerizonX-v2".into(),
            arch: std::env::consts::ARCH.into(),
            schema: 9,
            sequence: seq,
            sha256: format!("{:x}", sha2::Sha256::digest(elf)),
            size: elf.len(),
            target: "app".into(),
        })
        .unwrap();
        raw.push(b'\n');
        [signer.sign(&raw).as_ref(), &raw, elf].concat()
    }
    #[test]
    fn failed_signed_trial_keeps_database_and_blocks_replay() {
        let temp = tempfile::tempdir().unwrap();
        let home = temp.path();
        let signer = Ed25519KeyPair::from_seed_unchecked(&rand::random::<[u8; 32]>()).unwrap();
        let key = signer.public_key().as_ref();
        let app = App::open(home.join(".verizonx-v2-lab")).unwrap();
        {
            let s = app.store.lock().unwrap();
            s.db.execute("INSERT INTO owner VALUES(1,'fixture',?1)", [random_id()])
                .unwrap();
            s.db.execute(
                "INSERT INTO customers(id,checkpoint,remaining) VALUES('paid-user',0,4321000)",
                [],
            )
            .unwrap();
        }
        drop(app);
        let previous = fs::read("/bin/true").unwrap();
        snapshots::atomic(&home.join("slot-62"), &signed(&signer, &previous, 62)).unwrap();
        record(home, 62, 62).unwrap();
        let path = home.join("pending.vxu");
        let mut data = signed(&signer, &previous, 63);
        *data.last_mut().unwrap() ^= 1;
        snapshots::atomic(&path, &data).unwrap();
        assert!(pending_trial(home, key).unwrap().is_none());
        assert_eq!(state(home).unwrap(), (62, 62));
        *data.last_mut().unwrap() ^= 1;
        snapshots::atomic(&path, &data).unwrap();
        assert!(pending_trial(home, key).unwrap().is_none());
        assert_eq!(state(home).unwrap(), (63, 62));
        assert_eq!(history(home)[0].event, "rolled back");
        assert!(!home.join("slot-63").exists());
        assert!(boot(home, 62, key).unwrap().wait().unwrap().success());
        for db in [database(home), home.join("before-update.sqlite3")] {
            let c = Connection::open(&db).unwrap();
            assert_eq!(
                c.query_row(
                    "SELECT remaining FROM customers WHERE id='paid-user'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
                4321000
            );
            assert_eq!(
                c.query_row("SELECT username FROM owner", [], |r| r.get::<_, String>(0))
                    .unwrap(),
                "fixture"
            );
        }
        assert!(verify(key, &data, state(home).unwrap().0).is_err());
        snapshots::atomic(&path, &data).unwrap();
        assert!(pending_trial(home, key).unwrap().is_none());
        assert_eq!(history(home)[0].event, "rejected");
        assert_eq!(state(home).unwrap(), (63, 62));
        preflight(home).unwrap();
    }
}
