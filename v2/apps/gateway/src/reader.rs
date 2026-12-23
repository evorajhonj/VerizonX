//! Linux RX bench or explicitly enabled serial credit, never both.
use serde::Serialize;
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};

#[derive(Clone, Default, Serialize)]
pub struct Reading {
    #[serde(skip)]
    pub timing: (u64, u64),
    #[serde(skip)]
    pub serial_version: i64,
    pub active_port: Option<String>,
    pub enabled: bool,
    pub billing: bool,
    pub managed: bool,
    pub set_enabled: Option<bool>,
    pub fault: Option<&'static str>,
    pub credited: u64,
    pub online: bool,
    pub connections: u64,
    pub bursts: u64,
    pub last_count: u32,
    pub discarded: u64,
}
pub type Monitor = Arc<Mutex<Reading>>;

#[derive(Default)]
struct Counter {
    last: Option<u64>,
    count: u32,
}
const PROMAX_TIMING: (u64, u64) = (40, 350);
fn signal(bytes: &[u8], promax: bool) -> bool {
    if promax {
        bytes.contains(&0)
    } else {
        !bytes.is_empty()
    }
}

impl Counter {
    #[cfg(test)]
    fn observe(&mut self, ms: u64, data: bool) -> Option<u32> {
        self.sample(ms, data, (40, 280))
    }
    fn sample(&mut self, ms: u64, data: bool, timing: (u64, u64)) -> Option<u32> {
        let mut completed = None;
        if self.last.is_some_and(|t| ms.saturating_sub(t) >= timing.1) {
            completed = Some(self.count);
            self.last = None;
            self.count = 0;
        }
        if data && self.last.is_none_or(|t| ms.saturating_sub(t) > timing.0) {
            self.last = Some(ms);
            self.count = self.count.saturating_add(1);
        }
        completed
    }
}

#[cfg(target_os = "linux")]
fn open(path: &std::path::Path, baud: u32) -> std::io::Result<std::fs::File> {
    use std::os::{
        fd::AsRawFd,
        unix::fs::{FileTypeExt, OpenOptionsExt},
    };
    let path = path.canonicalize()?;
    let tty = path.to_str().unwrap_or("");
    let valid = ["/dev/ttyUSB", "/dev/pts/"].iter().any(|prefix| {
        tty.strip_prefix(prefix)
            .is_some_and(|suffix| !suffix.is_empty() && suffix.bytes().all(|b| b.is_ascii_digit()))
    });
    if !valid {
        return Err(std::io::Error::other("unsupported serial path"));
    }
    let file = std::fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOCTTY | libc::O_NONBLOCK | libc::O_NOFOLLOW)
        .open(path)?;
    if !file.metadata()?.file_type().is_char_device() {
        return Err(std::io::Error::other("not a tty"));
    }
    file.try_lock().map_err(std::io::Error::other)?;
    let fd = file.as_raw_fd();
    // SAFETY: file owns fd throughout. Only use the initialized termios after tcgetattr succeeds.
    unsafe {
        let mut raw = std::mem::MaybeUninit::<libc::termios>::uninit();
        if libc::tcgetattr(fd, raw.as_mut_ptr()) != 0 {
            return Err(std::io::Error::last_os_error());
        }
        let mut cfg = raw.assume_init();
        libc::cfmakeraw(&mut cfg);
        cfg.c_cflag &= !(libc::CSTOPB | libc::CRTSCTS);
        cfg.c_cflag |= libc::CLOCAL | libc::CREAD;
        cfg.c_cc[libc::VMIN] = 1;
        cfg.c_cc[libc::VTIME] = 0;
        let speed = match baud {
            300 => libc::B300,
            600 => libc::B600,
            1200 => libc::B1200,
            2400 => libc::B2400,
            4800 => libc::B4800,
            9600 => libc::B9600,
            _ => return Err(std::io::Error::other("unsupported speed")),
        };
        if libc::cfsetispeed(&mut cfg, speed) != 0
            || libc::cfsetospeed(&mut cfg, speed) != 0
            || libc::tcsetattr(fd, libc::TCSAFLUSH, &cfg) != 0
        {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(file)
}

#[cfg(not(target_os = "linux"))]
fn open(_: &std::path::Path, _: u32) -> std::io::Result<std::fs::File> {
    Err(std::io::Error::other("Linux serial bench only"))
}

fn pin(app: &crate::App, observed: i64, promax: bool) -> Option<String> {
    let mut store = app.store.lock().ok()?;
    // Pin on the first observation, never look up a new owner at burst completion.
    let id = store
        .db
        .query_row(
            "UPDATE leases SET deadline=min(started+120000,max(deadline,?1+?2))
        WHERE station=1 AND closed IS NULL AND started<?1 AND deadline>?1 RETURNING id",
            [observed, if promax { 5000 } else { 2000 }],
            |r| r.get::<_, String>(0),
        )
        .ok()?;
    store.pending = Some(id.clone());
    Some(id)
}
pub(crate) fn promax_twenty(db: &rusqlite::Connection) -> crate::Result<bool> {
    Ok(mapping(db)?.counts==[1,5,10] && config(db)?.promax && db.query_row(
        "SELECT NOT EXISTS(SELECT 1 FROM coin_faces WHERE enabled=1 AND (channel!=pesos OR pesos=20))",
        [],|r| r.get::<_,bool>(0))?)
}
fn serial_value(db: &rusqlite::Connection, pulses: u32) -> crate::Result<i64> {
    let m = mapping(db)?;
    if pulses == 20 && m.counts == [1, 5, 10] && config(db)?.promax {
        return Ok(20);
    }
    m.decode(pulses)
}
fn finish(app: &crate::App, lease: Option<String>, pulses: u32) -> bool {
    let Ok(mut store) = app.store.lock() else {
        return false;
    };
    let now = app.epoch + app.start.elapsed().as_millis() as i64;
    store.pending = None;
    if let Some(lease) = lease
        && let Ok(peso) = serial_value(&store.db, pulses)
    {
        let b = crate::ledger::Burst {
            lease,
            event: crate::random_id(),
            pulses: peso,
        };
        if crate::ledger::accept(&mut store.db, b, now, "serial").is_ok() {
            return true;
        }
    }
    let _ = crate::shop::log(
        &store.db,
        now,
        "Reader",
        &format!("Rejected {pulses} pulses"),
        None,
    );
    false
}

#[derive(Default, Debug, PartialEq, Eq, Clone, Copy, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Output {
    #[default]
    Off,
    Dtr,
    Txd,
}

impl Output {
    fn name(self) -> &'static str {
        match self {
            Self::Off => "off",
            Self::Dtr => "dtr",
            Self::Txd => "txd",
        }
    }
}

fn authorized(db: &rusqlite::Connection, now: i64) -> bool {
    db.query_row("SELECT NOT (SELECT held FROM link) AND EXISTS(SELECT 1 FROM leases WHERE station=1 AND closed IS NULL AND started<=?1 AND deadline>?1)",[now],|r|r.get::<_,bool>(0)).unwrap_or(false)
}

struct Gate<'a> {
    file: &'a std::fs::File,
    output: Output,
    invert: bool,
    enabled: Option<bool>,
}
impl Gate<'_> {
    fn set(&mut self, enabled: bool) -> std::io::Result<()> {
        if self.enabled == Some(enabled) || self.output == Output::Off {
            return Ok(());
        }
        self.enabled = None;
        #[cfg(target_os = "linux")]
        {
            use std::os::fd::AsRawFd;
            let fd = self.file.as_raw_fd();
            let asserted = enabled ^ self.invert;
            let mask = libc::TIOCM_DTR as libc::c_int;
            // SAFETY: live tty fd; DTR takes a pointer to an integer, BREAK no argument.
            let rc = unsafe {
                match self.output {
                    Output::Dtr => libc::ioctl(
                        fd,
                        if asserted {
                            libc::TIOCMBIS
                        } else {
                            libc::TIOCMBIC
                        },
                        &mask,
                    ),
                    Output::Txd => libc::ioctl(
                        fd,
                        if asserted {
                            libc::TIOCSBRK
                        } else {
                            libc::TIOCCBRK
                        },
                        0,
                    ),
                    Output::Off => unreachable!(),
                }
            };
            if rc < 0 {
                return Err(std::io::Error::last_os_error());
            }
            self.enabled = Some(enabled);
            Ok(())
        }
        #[cfg(not(target_os = "linux"))]
        Err(std::io::Error::other("Linux only"))
    }
}
impl Drop for Gate<'_> {
    fn drop(&mut self) {
        let _ = self.set(false);
    }
}

#[cfg(target_os = "linux")]
#[test]
fn virtual_set_output() {
    use std::os::fd::FromRawFd;
    let (mut tx, mut rx) = (-1, -1);
    // SAFETY: two distinct descriptor slots, no optional attributes.
    assert_eq!(
        unsafe {
            libc::openpty(
                &mut tx,
                &mut rx,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
            )
        },
        0
    );
    // SAFETY: descriptors returned by openpty are each consumed once.
    let (_master, file) = unsafe {
        (
            std::fs::File::from_raw_fd(tx),
            std::fs::File::from_raw_fd(rx),
        )
    };
    let mut gate = Gate {
        file: &file,
        output: Output::Txd,
        invert: false,
        enabled: None,
    };
    for state in [false, true, false] {
        gate.set(state).unwrap();
        assert_eq!(gate.enabled, Some(state));
    }
    gate.output = Output::Dtr;
    assert!(gate.set(true).is_err());
    assert_eq!(gate.enabled, None);
}

#[test]
fn lease_gate_follows_expiry_station_and_outage() {
    let db = rusqlite::Connection::open_in_memory().unwrap();
    assert!(!authorized(&db, 15));
    db.execute_batch(
        "CREATE TABLE link(held);INSERT INTO link VALUES(0);
    CREATE TABLE leases(station,closed,started,deadline);
    INSERT INTO leases VALUES(2,NULL,10,20),(1,12,10,20);",
    )
    .unwrap();
    assert!(!authorized(&db, 15));
    db.execute_batch("INSERT INTO leases VALUES(1,NULL,10,20);")
        .unwrap();
    assert!(!authorized(&db, 9));
    assert!(authorized(&db, 15));
    assert!(!authorized(&db, 20));
    db.execute_batch("UPDATE link SET held=1;").unwrap();
    assert!(!authorized(&db, 15));
}

#[derive(serde::Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct SerialConfig {
    pub version: i64,
    port: String,
    baud: u32,
    #[serde(default)]
    promax: bool,
    #[serde(default)]
    billing: bool,
    #[serde(default)]
    output: Output,
    #[serde(default)]
    invert: bool,
}
pub fn config(db: &rusqlite::Connection) -> crate::Result<SerialConfig> {
    let mut cfg = db.query_row(
        "SELECT version,port,baud,billing,output,invert,promax FROM serial_profile JOIN serial_config USING(id) JOIN serial_gate USING(id) WHERE id=1",
        [],
        |r| {
            Ok(SerialConfig {
                version: r.get(0)?,
                port: r.get(1)?,
                baud: r.get(2)?,
                billing:r.get(3)?,
                output:match r.get::<_,String>(4)?.as_str(){
                    "off"=>Output::Off,"dtr"=>Output::Dtr,"txd"=>Output::Txd,
                    _=>return Err(rusqlite::Error::InvalidQuery)
                },
                invert:r.get(5)?,promax:r.get(6)?,
            })
        },
    )?;
    if cfg.version == 0 && cfg.port == "auto" && crate::setup::on_appliance()
        && crate::auth::ready(db)? && mapping(db)?.counts == [1, 5, 10]
        && crate::setup::serial_adapters().values().copied().eq(["CP210x"])
    {
        cfg.baud = 9600;
        cfg.promax = true;
        cfg.billing = true;
    }
    Ok(cfg)
}
pub fn configure(
    db: &mut rusqlite::Connection,
    now: i64,
    c: SerialConfig,
    monitor: &Monitor,
) -> crate::Result<()> {
    use crate::Error;
    let managed = monitor.lock().map_err(|_| Error::Internal)?.managed;
    if (c.promax && c.baud != 9600)
        || (!managed && c.billing)
        || (c.output != Output::Off && (!c.billing || c.port == "auto"))
        || (c.output == Output::Off && c.invert)
    {
        return Err(Error::Invalid);
    }
    if !matches!(c.baud, 300 | 600 | 1200 | 2400 | 4800 | 9600)
        || (c.port != "auto" && !crate::setup::serial_ports().contains(&c.port))
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    if tx
        .prepare("SELECT 1 FROM leases WHERE station=1 AND closed IS NULL")?
        .exists([])?
    {
        return Err(Error::Busy);
    }
    if tx.execute(
        "UPDATE serial_config SET port=?1,baud=?2,version=version+1 WHERE id=1 AND version=?3",
        rusqlite::params![c.port, c.baud, c.version],
    )? != 1
    {
        return Err(Error::Conflict);
    }
    tx.execute("UPDATE serial_profile SET promax=?1 WHERE id=1", [c.promax])?;
    tx.execute(
        "UPDATE serial_gate SET billing=?1,output=?2,invert=?3 WHERE id=1",
        rusqlite::params![c.billing, c.output.name(), c.invert],
    )?;
    crate::shop::log(
        &tx,
        now,
        "Owner",
        &format!(
            "Serial reader: {} at {} baud, PROMAX={}, billing={}, SET={}, inverted={}",
            c.port,
            c.baud,
            c.promax,
            c.billing,
            c.output.name(),
            c.invert
        ),
        None,
    )?;
    let mut state = monitor.lock().map_err(|_| Error::Internal)?;
    tx.commit()?;
    state.serial_version = c.version + 1;
    if state.managed {
        state.billing = c.billing;
    }
    state.set_enabled = None;
    state.fault = None;
    state.online = false;
    state.active_port = None;
    Ok(())
}
pub fn start(app: crate::App) {
    if let Some(path) = std::env::var_os("VX_MANAGED_TTY") {
        app.reader.lock().unwrap().managed = true;
        start_path(app, path, false);
        return;
    }
    let credit = std::env::var_os("VX_COIN_TTY");
    let billing = credit.is_some();
    let Some(path) = credit.or_else(|| std::env::var_os("VX_BENCH_TTY")) else {
        return;
    };
    start_path(app, path, billing);
}
pub(crate) fn start_path(app: crate::App, path: std::ffi::OsString, billing: bool) {
    let initial = config(&app.store.lock().unwrap().db).expect("serial configuration");
    let monitor = app.reader.clone();
    let updates = app.updates.clone();
    let managed = monitor.lock().unwrap().managed;
    {
        let mut state = monitor.lock().unwrap();
        state.serial_version = initial.version;
        state.enabled = true;
        state.billing = if managed { initial.billing } else { billing };
    }
    std::thread::spawn(move || {
        use std::io::{ErrorKind, Read};
        loop {
            let Ok(cfg) = config(&app.store.lock().unwrap().db) else {
                std::thread::sleep(Duration::from_secs(2));
                continue;
            };
            let billing = if managed { cfg.billing } else { billing };
            monitor.lock().unwrap().billing = billing;
            let candidate = if path == "auto" {
                crate::setup::selected_reader(&cfg.port)
            } else {
                Some(std::path::PathBuf::from(&path))
            };
            if let Some(dev) = candidate
                && let Ok(file) = open(&dev, cfg.baud)
            {
                let output = if managed && billing {
                    cfg.output
                } else {
                    Output::Off
                };
                let mut gate = Gate {
                    file: &file,
                    output,
                    invert: cfg.invert,
                    enabled: None,
                };
                if gate.set(false).is_err() {
                    monitor.lock().unwrap().fault = Some("SET unavailable on this adapter");
                    updates.send_replace(());
                    std::thread::sleep(Duration::from_secs(2));
                    continue;
                }
                {
                    let mut r = monitor.lock().unwrap();
                    r.fault = None;
                    r.set_enabled = gate.enabled;
                    if r.serial_version != cfg.version {
                        continue;
                    }
                    r.active_port = Some(dev.to_string_lossy().into_owned());
                    r.online = true;
                    r.connections += 1;
                }
                updates.send_replace(());
                let start = std::time::Instant::now();
                let mut count = Counter::default();
                let mut pinned = None;
                let mut timing = (40, 280);
                let mut bytes = [0; 16];
                let mut checked = std::time::Instant::now();
                let mut next_gate = 0;
                loop {
                    if monitor.lock().unwrap().serial_version != cfg.version {
                        break;
                    }
                    if path == "auto" && checked.elapsed() >= Duration::from_millis(500) {
                        checked = std::time::Instant::now();
                        if crate::setup::selected_reader(&cfg.port).as_ref() != Some(&dev)
                            || (managed && cfg.version == 0 && !config(&app.store.lock().unwrap().db)
                                .is_ok_and(|next| next.billing == cfg.billing && next.baud == cfg.baud))
                        {
                            break;
                        }
                    }
                    let elapsed = start.elapsed().as_millis() as u64;
                    if output != Output::Off && elapsed >= next_gate {
                        next_gate = elapsed + 50;
                        let permit = {
                            let store = app.store.lock().unwrap();
                            let now = app.epoch + app.start.elapsed().as_millis() as i64;
                            (!store.network.lab || store.network.wan) && authorized(&store.db, now)
                        };
                        if gate.enabled != Some(permit) {
                            if gate.set(permit).is_err() {
                                monitor.lock().unwrap().fault = Some("SET control failed");
                                break;
                            }
                            monitor.lock().unwrap().set_enabled = gate.enabled;
                            updates.send_replace(());
                        }
                    }
                    let data = match (&file).read(&mut bytes) {
                        Ok(0) => break,
                        Ok(n) => signal(&bytes[..n], cfg.promax),
                        Err(e) if e.kind() == ErrorKind::WouldBlock => false,
                        Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                        Err(_) => break,
                    };
                    let observed = app.epoch + app.start.elapsed().as_millis() as i64;
                    let before = count.count;
                    if before == 0 && data {
                        timing = if cfg.promax {
                            PROMAX_TIMING
                        } else {
                            monitor.lock().unwrap().timing
                        };
                    }
                    let done = count.sample(start.elapsed().as_millis() as u64, data, timing);
                    if let Some(n) = done {
                        let accepted = billing && finish(&app, pinned.take(), n);
                        let mut state = monitor.lock().unwrap();
                        if billing {
                            if accepted {
                                state.credited += 1
                            } else {
                                state.discarded += 1
                            }
                        }
                        state.bursts += 1;
                        state.last_count = n;
                        updates.send_replace(());
                    }
                    if billing && data && (before == 0 || done.is_some()) {
                        pinned = pin(&app, observed, cfg.promax);
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
                drop(gate);
                if billing {
                    let mut store = app.store.lock().unwrap();
                    if monitor.lock().unwrap().serial_version != cfg.version {
                        continue;
                    }
                    store.pending = None;
                    let now = app.epoch + app.start.elapsed().as_millis() as i64;
                    let _ = store.db.execute(
                        "UPDATE leases SET closed=?1,outcome='saved' WHERE closed IS NULL AND station=1",
                        [now],
                    );
                    let _ = crate::shop::log(&store.db, now, "Reader", "Disconnected", None);
                    monitor.lock().unwrap().online = false;
                }
                let mut state = monitor.lock().unwrap();
                state.online = false;
                state.active_port = None;
                state.set_enabled = None;
                if count.count != 0 {
                    state.discarded += 1;
                }
                updates.send_replace(());
            }
            std::thread::sleep(Duration::from_secs(2));
        }
    });
}

#[test]
fn debounce_and_quiet_gap() {
    let mut c = Counter::default();
    for t in [0, 10, 40, 70, 140, 210, 280] {
        assert_eq!(c.observe(t, true), None)
    }
    assert_eq!(c.observe(559, false), None);
    assert_eq!(c.observe(560, true), Some(5));
    assert_eq!(c.observe(840, false), Some(1));
    assert_eq!(c.observe(1200, false), None);
}

#[derive(Serialize, serde::Deserialize, Copy, Clone)]
#[serde(deny_unknown_fields)]
pub struct Mapping {
    pub(crate) version: i64,
    pub(crate) counts: [u32; 3],
}
impl Mapping {
    pub(crate) fn validate(&self) -> crate::Result<()> {
        if self.counts.iter().any(|n| *n > 32)
            || self.counts == [0; 3]
            || self
                .counts
                .iter()
                .enumerate()
                .any(|(i, n)| *n != 0 && self.counts[..i].contains(n))
        {
            return Err(crate::Error::Invalid);
        }
        Ok(())
    }
    pub(crate) fn decode(&self, pulses: u32) -> crate::Result<i64> {
        self.validate()?;
        self.counts
            .iter()
            .position(|n| *n == pulses && pulses != 0)
            .map(|i| [1, 5, 10][i])
            .ok_or(crate::Error::Invalid)
    }
}
pub fn mapping(db: &rusqlite::Connection) -> crate::Result<Mapping> {
    Ok(db.query_row(
        "SELECT version,one,five,ten FROM pulse_mapping WHERE id=1",
        [],
        |r| {
            Ok(Mapping {
                version: r.get(0)?,
                counts: [r.get(1)?, r.get(2)?, r.get(3)?],
            })
        },
    )?)
}
pub fn save_mapping(db: &mut rusqlite::Connection, n: i64, m: Mapping) -> crate::Result<()> {
    m.validate()?;
    let tx = db.transaction()?;
    if tx
        .prepare("SELECT 1 FROM leases WHERE station=1 AND closed IS NULL")?
        .exists([])?
    {
        return Err(crate::Error::Busy);
    }
    let [one, five, ten] = m.counts;
    if tx.execute(
        "UPDATE pulse_mapping SET version=version+1,one=?1,five=?2,ten=?3 WHERE version=?4",
        rusqlite::params![one, five, ten, m.version],
    )? != 1
    {
        return Err(crate::Error::Conflict);
    }
    crate::shop::log(
        &tx,
        n,
        "Owner",
        &format!("Serial pulses: PHP 1={one}, PHP 5={five}, PHP 10={ten}"),
        None,
    )?;
    tx.commit()?;
    Ok(())
}
#[test]
fn serial_mapping_is_atomic_and_calibration_cannot_sell() {
    let mut db = rusqlite::Connection::open_in_memory().unwrap();
    crate::ledger::initialize(&mut db, 0).unwrap();
    let initial = mapping(&db).unwrap();
    assert_eq!(initial.decode(5).unwrap(), 5);
    for counts in [[2, 2, 0], [0, 0, 0], [1, 5, 33]] {
        assert!(save_mapping(&mut db, 1, Mapping { counts, ..initial }).is_err());
    }
    let next = Mapping {
        counts: [0, 2, 4],
        ..initial
    };
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',1);INSERT INTO leases(id,station,customer,started,deadline) VALUES('slot',1,'a',1,5000)").unwrap();
    assert_eq!(save_mapping(&mut db, 1, next), Err(crate::Error::Busy));
    crate::ledger::initialize(&mut db, 2).unwrap();
    save_mapping(&mut db, 3, next).unwrap();
    assert_eq!(
        save_mapping(&mut db, 4, initial),
        Err(crate::Error::Conflict)
    );
    crate::ledger::initialize(&mut db, 5).unwrap();
    let saved = mapping(&db).unwrap();
    assert_eq!(saved.decode(2).unwrap(), 5);
    assert_eq!(saved.decode(4).unwrap(), 10);
    assert!(saved.decode(1).is_err());
    assert!(saved.decode(0).is_err());
    assert_eq!(crate::ledger::stats(&db, 6).unwrap()["sales"], 0);
}

#[test]
fn promax_capture_and_rapid_boundaries() {
    let mut c = Counter::default();
    let mut coins = Vec::new();
    let capture = include_str!("../../../db/fixtures/cp2102-ms.txt");
    for t in capture
        .split_whitespace()
        .map(|t| t.parse::<u64>().unwrap())
    {
        if let Some(n) = c.sample(t, signal(&[0], true), PROMAX_TIMING) {
            coins.push(n);
        }
    }
    coins.push(c.sample(100000, false, PROMAX_TIMING).unwrap());
    assert_eq!(coins, [5, 5, 1, 5, 10, 20, 20, 20, 20]);
    assert_eq!(c.sample(100001, false, PROMAX_TIMING), None);
    assert!(!signal(&[1, 255], true));
    assert_eq!(c.sample(101000, true, PROMAX_TIMING), None);
    assert_eq!(c.sample(101040, true, PROMAX_TIMING), None);
    assert_eq!(c.sample(101350, true, PROMAX_TIMING), Some(1));
    assert_eq!(c.sample(101699, false, PROMAX_TIMING), None);
    assert_eq!(c.sample(101700, false, PROMAX_TIMING), Some(1));

    let mut db = rusqlite::Connection::open_in_memory().unwrap();
    crate::ledger::initialize(&mut db, 0).unwrap();
    assert!(serial_value(&db, 20).is_err());
    db.execute_batch(
        "UPDATE serial_profile SET promax=1;UPDATE serial_config SET baud=9600;
        INSERT INTO customers(id,checkpoint) VALUES('a',0);",
    )
    .unwrap();
    let lease = crate::ledger::apply(
        &mut db,
        "a",
        crate::ledger::Command {
            request: crate::random_id(),
            action: crate::ledger::Action::Reserve,
        },
        0,
    )
    .unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_owned();
    for (i, n) in coins.iter().enumerate() {
        let event = crate::random_id();
        let pulses = serial_value(&db, *n).unwrap();
        let burst = || crate::ledger::Burst {
            lease: lease.clone(),
            event: event.clone(),
            pulses,
        };
        for replay in [false, true] {
            let res = crate::ledger::accept(&mut db, burst(), i as i64 + 1, "serial").unwrap();
            assert_eq!(res["replayed"], replay);
        }
    }
    let receipt = crate::ledger::apply(
        &mut db,
        "a",
        crate::ledger::Command {
            request: crate::random_id(),
            action: crate::ledger::Action::Finish { lease },
        },
        100,
    )
    .unwrap();
    assert_eq!(receipt["cents"], 10600);
    assert_eq!(receipt["seconds"], 108900);
    assert_eq!(
        crate::ledger::view(&db, "a", 100).unwrap()["remaining_ms"],
        108900000
    );
    db.execute_batch("UPDATE pulse_mapping SET five=20")
        .unwrap();
    assert_eq!(serial_value(&db, 20).unwrap(), 5);
}
