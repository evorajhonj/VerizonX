//! BIOS A/B: no disk argument and no whole-disk writes. The boot service
//! authenticates the bundle independently of the unprivileged downloader.
use super::*;
use sha2::{Digest, Sha256};
use std::io::{Seek, SeekFrom};
use std::os::unix::fs::{FileTypeExt, OpenOptionsExt};
const BOOT: &str = "/mnt/vxboot";
const SHARED: &str = "/mnt/vxdata";
const SLOT: usize = 96 * 1024 * 1024;
const LIMIT: u64 = 32 * 1024 * 1024;
pub const ASSET: &str = "VerizonX-v2-eee-i686.vxb";

pub fn test_channel() -> bool {
    #[cfg(test)]
    if std::env::var_os("VX_TEST_PRERELEASE").is_some() {
        return true;
    }
    enabled() && Disk::new("/rom/etc/vx-test-feed").is_file()
}
pub fn enabled() -> bool {
    vm_disk::appliance() && Disk::new("/rom/etc/vx-ab").is_file()
}
pub fn floor() -> io::Result<u64> {
    fs::read_to_string("/tmp/vx-floor")?
        .trim()
        .parse()
        .map_err(|_| bad())
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Header {
    pub sequence: u64,
    product: String,
    schema: u32,
    kernel: usize,
    root: usize,
    sha256: String,
}
pub fn verify_full(key: &[u8], raw: &[u8]) -> io::Result<Header> {
    if raw.len() as u64 > LIMIT {
        return Err(bad());
    }
    let (sig, body) = raw.split_at_checked(64).ok_or_else(bad)?;
    let n = body
        .iter()
        .take(2048)
        .position(|v| *v == 10)
        .ok_or_else(bad)?
        + 1;
    let (line, payload) = body.split_at(n);
    UnparsedPublicKey::new(&ED25519, key)
        .verify(line, sig)
        .map_err(|_| bad())?;
    let h: Header = serde_json::from_slice(line)?;
    if h.product != "VerizonX-eee-i686-ab1"
        || h.schema != 9
        || h.sequence <= 61
        || !(1024 * 1024..=12 * 1024 * 1024).contains(&h.kernel)
        || h.root < 1024 * 1024
        || h.kernel.checked_add(h.root) != Some(payload.len())
        || payload.get(514..518) != Some(b"HdrS")
        || &payload[h.kernel..h.kernel + 4] != b"hsqs"
        || format!("{:x}", Sha256::digest(payload)) != h.sha256
    {
        return Err(bad());
    }
    Ok(h)
}
fn env(name: &str, value: u8) -> Vec<u8> {
    let mut bytes = format!("# GRUB Environment Block\n{name}={value}\n").into_bytes();
    bytes.resize(1024, b'#');
    bytes
}
fn text(p: impl AsRef<Disk>) -> io::Result<String> {
    Ok(fs::read_to_string(p)?.trim().to_string())
}
fn layout() -> io::Result<(u8, String)> {
    if !enabled() || unsafe { libc::geteuid() } != 0 {
        return Err(bad());
    }
    let mounts = fs::read_to_string("/proc/self/mountinfo")?;
    let device = |path: &str| -> io::Result<PathBuf> {
        let dev = mounts
            .lines()
            .find(|l| l.split_whitespace().nth(4) == Some(path))
            .and_then(|l| l.split_whitespace().nth(2))
            .ok_or_else(bad)?;
        fs::canonicalize(format!("/sys/dev/block/{dev}"))
    };
    let rom = device("/rom")?;
    let n: u8 = text(rom.join("partition"))?.parse().map_err(|_| bad())?;
    if !matches!(n, 2 | 3) {
        return Err(bad());
    }
    let parent = rom.parent().ok_or_else(bad)?;
    let drive = parent
        .file_name()
        .and_then(|x| x.to_str())
        .ok_or_else(bad)?;
    if !drive.starts_with("sd") || drive.len() != 3 || !drive.as_bytes()[2].is_ascii_lowercase() {
        return Err(bad());
    }
    for (num, start, size) in [
        (1, 2048, 98304),
        (2, 100352, 196608),
        (3, 296960, 196608),
        (4, 493568, 1048576),
    ] {
        let part = parent.join(format!("{drive}{num}"));
        if text(part.join("start"))? != start.to_string()
            || text(part.join("size"))? != size.to_string()
            || (num == 1 && device(BOOT)? != part)
            || (num == 4 && device(SHARED)? != part)
        {
            return Err(bad());
        }
    }
    if text(format!("{BOOT}/layout"))? != "VX-EEE-AB1"
        || text(format!("{SHARED}/layout"))? != "VX-EEE-AB1"
    {
        return Err(bad());
    }
    Ok((n, drive.into()))
}
fn safe_read(path: &Disk) -> io::Result<Vec<u8>> {
    let f = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    if !f.metadata()?.is_file() || f.metadata()?.len() > LIMIT {
        return Err(bad());
    }
    let mut data = Vec::new();
    f.take(LIMIT + 1).read_to_end(&mut data)?;
    Ok(data)
}
pub fn install() -> io::Result<()> {
    let (n, disk) = layout()?;
    let boot = Disk::new(BOOT);
    if fs::read(boot.join("active.env"))? != env("active", n)
        || text("/proc/cmdline")?.contains("vxtrial=1")
    {
        return Err(bad());
    }
    let pkg = Disk::new("/mnt/vxdata/live/pending.vxb");
    let data = safe_read(pkg)?;
    let h = verify_full(&fs::read("/rom/etc/vx-update.pub")?, &data)?;
    let floor: u64 = text(boot.join("floor"))?.parse().map_err(|_| bad())?;
    if h.sequence <= floor {
        return Err(bad());
    }
    let root = &data[data.len() - h.root..];
    let kernel = &data[data.len() - h.root - h.kernel..data.len() - h.root];
    let other = 5 - n;
    let dest = format!("/dev/{disk}{other}");
    if !fs::symlink_metadata(&dest)?.file_type().is_block_device() {
        return Err(bad());
    }
    let mut f = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_EXCL | libc::O_NOFOLLOW)
        .open(dest)?;
    if f.seek(SeekFrom::End(0))? != SLOT as u64 {
        return Err(bad());
    }
    f.rewind()?;
    f.write_all(root)?;
    io::copy(&mut io::repeat(0).take((SLOT - root.len()) as u64), &mut f)?;
    f.sync_all()?;
    f.rewind()?;
    let mut check = vec![0; root.len()];
    f.read_exact(&mut check)?;
    if check != root {
        return Err(bad());
    }
    let dst = boot.join(format!("kernel{other}"));
    snapshots::atomic(&dst, kernel)?;
    if fs::read(dst)? != kernel {
        return Err(bad());
    }
    snapshots::atomic(&boot.join("floor"), h.sequence.to_string().as_bytes())?;
    fs::remove_file(pkg)?;
    snapshots::atomic(&boot.join("trial.env"), &env("trial", other))?;
    Ok(())
}
pub fn commit() -> io::Result<()> {
    let (n, _) = layout()?;
    let boot = Disk::new(BOOT);
    if !text("/proc/cmdline")?.contains("vxtrial=1")
        || fs::read(boot.join("active.env"))? != env("active", 5 - n)
        || text("/rom/etc/vx-ab")? != text(boot.join("floor"))?
    {
        return Err(bad());
    }
    let mut good = 0;
    for _ in 0..90 {
        std::thread::sleep(Duration::from_secs(1));
        if healthy() && portal_ready() {
            good += 1
        } else {
            good = 0
        }
        if good >= 12 {
            snapshots::atomic(&boot.join("active.env"), &env("active", n))?;
            return Ok(());
        }
    }
    Err(bad())
}

#[cfg(test)]
#[test]
#[ignore = "Create a synthetic A/B upgrade dataset only when requested"]
fn ab_fixture_records() {
    let out = PathBuf::from(std::env::var_os("VX_AB_FIXTURE").unwrap());
    fs::create_dir(&out).unwrap();
    let mut db = Connection::open(out.join("lab-v2.sqlite3")).unwrap();
    ledger::initialize(&mut db, 1700000000000).unwrap();
    db.execute_batch("INSERT INTO owner VALUES(1,'bench','disabled');
      INSERT INTO customers(id,remaining,paused,checkpoint) VALUES('bench',4321000,1,1700000000000);
      INSERT INTO leases(id,station,customer,started,deadline,closed,outcome) VALUES('sale',1,'bench',10,20,15,'paid');
      INSERT INTO receipts(lease,customer,station,cents,seconds,created) VALUES('sale','bench',1,500,3600,1700000000000);
      INSERT INTO vouchers(digest,minutes,issued,expires) VALUES('bench-voucher',75,1700000000000,4102444800000);
      UPDATE tariffs SET minutes=19 WHERE pulses=1;").unwrap();
    controls::verify(&db).unwrap();
}
