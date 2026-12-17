//! Only used by the isolated VM preinit hook, before the writable overlay exists.
use std::fs;
use std::io::{self, Read, Seek, SeekFrom, Write};

fn require(ok: bool) -> io::Result<()> {
    if ok {
        Ok(())
    } else {
        Err(io::Error::other("unexpected guest disk layout"))
    }
}

pub fn appliance() -> bool {
    cfg!(feature = "appliance") && std::path::Path::new("/rom/etc/vx-appliance").is_file()
}

pub fn router() -> bool {
    fixture() || appliance()
}

const START: u64 = 33792;
const BASE: u64 = 128 * 2048;
fn field(m: &[u8], i: usize) -> u32 {
    u32::from_le_bytes(m[i..i + 4].try_into().unwrap())
}
fn capacity(m: &[u8; 512], sectors: u64) -> io::Result<u32> {
    require(
        (START + BASE..=START + 8192 * 2048).contains(&sectors)
            && (sectors - START).is_multiple_of(2048)
            && m[510..] == [85, 170]
            && m[450] == 131
            && m[466] == 131
            && field(m, 454) == 512
            && field(m, 458) == 32768
            && field(m, 470) == START as u32
            && field(m, 474) == BASE as u32
            && m[478..510].iter().all(|b| *b == 0),
    )?;
    Ok((sectors - START) as u32)
}

pub fn fixture() -> bool {
    std::path::Path::new("/etc/vx-guest").is_file()
        && fs::read_to_string("/sys/block/sda/device/model")
            .is_ok_and(|m| m.trim() == "VX14-ROUTER")
}
fn number(file: &str) -> io::Result<u64> {
    fs::read_to_string(file)?
        .trim()
        .parse()
        .map_err(io::Error::other)
}
pub fn grow() -> io::Result<()> {
    use std::os::unix::fs::{FileTypeExt, MetadataExt, OpenOptionsExt};
    require(fixture() && !std::path::Path::new("/overlay/upper").exists())?;
    let sectors = number("/sys/block/sda/size")?;
    let efi = std::path::Path::new("/sys/firmware/efi").exists();
    let part = number("/sys/block/sda/sda2/size")?;
    require(
        number("/sys/block/sda/queue/logical_block_size")? == 512
            && number("/sys/block/sda/sda2/start")? == if efi { EFI_START } else { START },
    )?;
    if !efi && START + part == sectors {
        println!("ready");
        return Ok(());
    }
    require(efi || part == BASE)?;
    let mut disk = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .custom_flags(libc::O_NOFOLLOW)
        .open("/dev/sda")?;
    let meta = disk.metadata()?;
    require(meta.file_type().is_block_device() && meta.rdev() == 2048)?;
    if efi {
        let changed = gpt(&mut disk, sectors, part)?;
        println!("{}", if changed { "reboot" } else { "ready" });
        return Ok(());
    }
    let mut m = [0u8; 512];
    disk.read_exact(&mut m)?;
    let count = capacity(&m, sectors)?;
    disk.seek(SeekFrom::Start(START * 512))?;
    let mut sb = [0u8; 96];
    disk.read_exact(&mut sb)?;
    let used = u64::from_le_bytes(sb[40..48].try_into().unwrap());
    require(&sb[..4] == b"hsqs" && (97..BASE * 512).contains(&used))?;
    // Never absorb a previous overlay, partition, or nonzero unallocated tail.
    disk.seek(SeekFrom::Start(START * 512 + used))?;
    let mut buf = vec![0; 262144];
    let mut left = u64::from(count) * 512 - used;
    while left > 0 {
        let n = left.min(buf.len() as u64) as usize;
        disk.read_exact(&mut buf[..n])?;
        require(buf[..n].iter().all(|b| *b == 0))?;
        left -= n as u64;
    }
    disk.seek(SeekFrom::Start(474))?;
    disk.write_all(&count.to_le_bytes())?;
    disk.sync_all()?;
    disk.rewind()?;
    let mut check = [0; 512];
    disk.read_exact(&mut check)?;
    m[474..478].copy_from_slice(&count.to_le_bytes());
    require(m == check)?;
    println!("reboot");
    Ok(())
}

#[test]
fn reject_unknown_layout() {
    let mut m = [0u8; 512];
    m[510..].copy_from_slice(&[85, 170]);
    m[450] = 131;
    m[466] = 131;
    for (offset, value) in [(454, 512u32), (458, 32768), (470, 33792), (474, 262144)] {
        m[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
    }
    assert_eq!(capacity(&m, START + 512 * 2048).unwrap(), 1048576);
    for bad in [0, START + BASE - 1, START + BASE + 1, START + 8193 * 2048] {
        assert!(capacity(&m, bad).is_err());
    }
    for i in [450, 454, 458, 466, 470, 474, 478, 510] {
        m[i] ^= 1;
        assert!(capacity(&m, START + 512 * 2048).is_err());
        m[i] ^= 1;
    }
}

// EFI fixture: signed base layout, two GPT copies and an empty SquashFS tail.
const EFI_START: u64 = 33280;
fn crc(data: &[u8]) -> u32 {
    let mut v = !0u32;
    for b in data {
        v ^= u32::from(*b);
        for _ in 0..8 {
            v = (v >> 1) ^ (0xedb88320 & 0u32.wrapping_sub(v & 1));
        }
    }
    !v
}
fn qword(data: &[u8], offset: usize) -> u64 {
    u64::from_le_bytes(data[offset..offset + 8].try_into().unwrap())
}
fn header(template: &[u8], entries: &[u8], end: u64, backup: bool) -> Vec<u8> {
    let mut h = template.to_vec();
    let (current, other, table) = if backup {
        (end + 32, 1, end)
    } else {
        (1, end + 32, 2)
    };
    for (i, num) in [
        (24, current),
        (32, other),
        (40, 34),
        (48, end - 1),
        (72, table),
    ] {
        h[i..i + 8].copy_from_slice(&num.to_le_bytes());
    }
    h[88..92].copy_from_slice(&crc(entries).to_le_bytes());
    h[16..20].fill(0);
    let sum = crc(&h[..92]);
    h[16..20].copy_from_slice(&sum.to_le_bytes());
    h
}
fn blank(disk: &mut fs::File, start: u64, end: u64) -> io::Result<()> {
    disk.seek(SeekFrom::Start(start))?;
    let mut left = end
        .checked_sub(start)
        .ok_or_else(|| io::Error::other("negative tail"))?;
    let mut buf = vec![0; 262144];
    while left != 0 {
        let n = left.min(buf.len() as u64) as usize;
        disk.read_exact(&mut buf[..n])?;
        require(buf[..n].iter().all(|b| *b == 0))?;
        left -= n as u64;
    }
    Ok(())
}
fn write_checked(disk: &mut fs::File, offset: u64, bytes: &[u8]) -> io::Result<()> {
    disk.seek(SeekFrom::Start(offset))?;
    disk.write_all(bytes)?;
    disk.sync_all()?;
    disk.seek(SeekFrom::Start(offset))?;
    let mut check = vec![0; bytes.len()];
    disk.read_exact(&mut check)?;
    require(check == bytes)
}
fn gpt(disk: &mut fs::File, sectors: u64, part: u64) -> io::Result<bool> {
    let old = EFI_START + part;
    require((old + 33..=EFI_START + 8192 * 2048 + 33).contains(&sectors) && part >= BASE)?;
    let end = sectors - 33;
    require((end - EFI_START).is_multiple_of(2048))?;
    let mut m = [0; 512];
    let mut h = [0; 512];
    let mut entries = vec![0; 16384];
    disk.rewind()?;
    disk.read_exact(&mut m)?;
    disk.read_exact(&mut h)?;
    disk.read_exact(&mut entries)?;
    require(
        m[510..] == [85, 170]
            && m[450] == 238
            && field(&m, 454) == 1
            && field(&m, 458) == (old + 32) as u32
            && m[462..510].iter().all(|b| *b == 0)
            && &h[..8] == b"EFI PART"
            && field(&h, 8) == 65536
            && field(&h, 12) == 92
            && field(&h, 80) == 128
            && field(&h, 84) == 128
            && header(&h, &entries, old, false) == h,
    )?;
    for (i, p) in entries.as_chunks::<128>().0.iter().enumerate() {
        let range = match i {
            0 => (512, 33279),
            1 => (EFI_START, old - 1),
            127 => (34, 511),
            _ => {
                require(p.iter().all(|b| *b == 0))?;
                continue;
            }
        };
        require((qword(p, 32), qword(p, 40)) == range)?;
    }
    disk.seek(SeekFrom::Start(old * 512))?;
    let mut backup = vec![0; 33 * 512];
    disk.read_exact(&mut backup)?;
    require(backup[..16384] == entries && backup[16384..] == header(&h, &entries, old, true))?;
    if old == end {
        return Ok(false);
    }
    require(part == BASE)?;
    disk.seek(SeekFrom::Start(EFI_START * 512))?;
    let mut sb = [0; 96];
    disk.read_exact(&mut sb)?;
    let used = qword(&sb, 40);
    require(&sb[..4] == b"hsqs" && (97..BASE * 512).contains(&used))?;
    blank(disk, EFI_START * 512 + used, old * 512)?;
    blank(disk, (old + 33) * 512, end * 512)?;
    entries[168..176].copy_from_slice(&(end - 1).to_le_bytes());
    let secondary = [entries.clone(), header(&h, &entries, end, true)].concat();
    let mut tail = vec![0; secondary.len()];
    disk.read_exact(&mut tail)?;
    require(tail == secondary || tail.iter().all(|b| *b == 0))?;
    write_checked(disk, end * 512, &secondary)?;
    m[458..462].copy_from_slice(&((end + 32) as u32).to_le_bytes());
    let primary = [m.to_vec(), header(&h, &entries, end, false), entries].concat();
    write_checked(disk, 0, &primary)?;
    write_checked(disk, old * 512, &[0; 33 * 512])?;
    Ok(true)
}

#[test]
fn known_gpt_crc() {
    assert_eq!(crc(b"123456789"), 0xcbf43926)
}
