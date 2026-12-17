use super::*;
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReaderPlan {
    pub board: String,
    pub link: String,
    mode: String,
    edge: String,
    bias: String,
    relay_low: bool,
    delay: u16,
    led: bool,
    quick: bool,
    debounce: u16,
    notes: bool,
    note_gap: u16,
    note_counts: [u8; 3],
}
impl ReaderPlan {
    fn validate(&self) -> Result<()> {
        if !matches!(self.board.as_str(), "ESP32" | "VX-USB")
            || !matches!(self.link.as_str(), "lan" | "wifi")
            || !matches!(self.mode.as_str(), "gpio" | "serial")
            || (self.board == "VX-USB" && (self.link != "lan" || self.mode != "serial"))
            || !matches!(self.edge.as_str(), "rising" | "falling")
            || !matches!(self.bias.as_str(), "up" | "down" | "none")
            || self.delay > 3000
            || !(5..=250).contains(&self.debounce)
            || !(5..=500).contains(&self.note_gap)
            || self.note_counts.iter().any(|v| !(1..=100).contains(v))
            || self
                .note_counts
                .iter()
                .collect::<std::collections::HashSet<_>>()
                .len()
                != 3
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}
pub fn lookup(db: &Connection, id: i64) -> Result<Option<ReaderPlan>> {
    let raw: Option<String> = db
        .query_row(
            "SELECT profile FROM reader_plans WHERE station=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    raw.map(|s| serde_json::from_str(&s).map_err(|_| Error::Invalid))
        .transpose()
}
pub fn list(db: &Connection) -> Result<Value> {
    let mut q =
        db.prepare("SELECT station,version,profile,release FROM reader_plans ORDER BY station")?;
    let rows=q.query_map([],|r|Ok(json!({"station":r.get::<_,i64>(0)?,"version":r.get::<_,i64>(1)?,"profile":serde_json::from_str::<Value>(&r.get::<_,String>(2)?).unwrap_or_default(),"release":r.get::<_,Option<String>>(3)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}
pub fn configure(db: &mut Connection, n: i64, id: i64, version: i64, p: ReaderPlan) -> Result<()> {
    p.validate()?;
    let tx = db.transaction()?;
    if id<=1 || version<0 || !tx.query_row("SELECT EXISTS(SELECT 1 FROM stations WHERE id=?1 AND enabled AND reader_hash IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL)",[id],|r|r.get::<_,bool>(0))?{return Err(Error::Conflict)}
    let raw = serde_json::to_string(&p).map_err(|_| Error::Invalid)?;
    if tx.execute("INSERT INTO reader_plans(station,version,profile) SELECT ?1,?2+1,?3 WHERE ?2=0 OR EXISTS(SELECT 1 FROM reader_plans WHERE station=?1 AND version=?2) ON CONFLICT(station) DO UPDATE SET profile=excluded.profile,version=excluded.version,release=NULL WHERE version=?2",rusqlite::params![id,version,raw])?!=1{return Err(Error::Conflict)}
    shop::log(
        &tx,
        n,
        "Owner",
        &format!("Saved reader signals for station #{id}"),
        None,
    )?;
    tx.commit()?;
    Ok(())
}
pub fn rollout(
    db: &mut Connection,
    n: i64,
    ids: Vec<i64>,
    board: String,
    sequence: u32,
    digest: String,
) -> Result<()> {
    if ids.is_empty()
        || ids.len() > 64
        || sequence == 0
        || digest.len() != 64
        || !digest
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let release = format!("{sequence}:{digest}");
    for id in &ids {
        let profile = lookup(&tx, *id)?.ok_or(Error::Conflict)?;
        if profile.board!=board || tx.execute("UPDATE reader_plans SET release=?2,version=version+1 WHERE station=?1 AND (release IS NULL OR CAST(release AS INTEGER)<?3) AND EXISTS(SELECT 1 FROM stations WHERE id=?1 AND enabled AND reader_hash IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL)",rusqlite::params![id,release,sequence])?!=1{return Err(Error::Conflict)}
    }
    shop::log(
        &tx,
        n,
        "Owner",
        &format!("Staged {board} reader update {sequence} for {ids:?}"),
        None,
    )?;
    tx.commit()?;
    Ok(())
}
pub fn package(db: &Connection, id: i64) -> Result<Option<String>> {
    Ok(db
        .query_row(
            "SELECT release FROM reader_plans WHERE station=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?
        .flatten())
}

#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct NetworkPlan {
    version: u32,
    bridge: bool,
    secondary: bool,
    gaming: bool,
    browsing: bool,
    tether: bool,
    ads: bool,
    modem_nat: bool,
    targets: [String; 2],
    radio: bool,
    ssid: String,
    hidden: bool,
    country: String,
    channel: u8,
    encryption: String,
    wireless_uplink: bool,
}
impl NetworkPlan {
    fn valid(&self) -> bool {
        matches!(self.country.as_str(), "PH" | "US" | "JP")
            && (1..=11).contains(&self.channel)
            && matches!(self.encryption.as_str(), "wpa2" | "wpa3")
            && !self.ssid.trim().is_empty()
            && self.ssid.len() <= 32
            && !self.ssid.chars().any(char::is_control)
            && (!self.wireless_uplink || self.radio)
            && matches!(self.targets[0].as_str(), "198.51.100.2" | "198.51.100.3")
            && matches!(self.targets[1].as_str(), "203.0.113.2" | "203.0.113.3")
    }
}
pub fn current(s: &Store) -> Result<NetworkPlan> {
    read_plan(s.proof.with_file_name("fabric.json"))
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn boot_profile() -> Result<String> {
    if !vm_disk::fixture() {
        return Err(Error::Invalid);
    }
    let p = read_plan("/etc/verizonx/.verizonx-v2-lab/fabric.json".into())?;
    Ok(format!(
        "{} {} {} {} {} {} {} {} {} {}",
        p.bridge as u8,
        p.secondary as u8,
        p.gaming as u8,
        p.browsing as u8,
        p.tether as u8,
        p.ads as u8,
        p.modem_nat as u8,
        p.radio as u8,
        p.targets[0],
        p.targets[1]
    ))
}
fn read_plan(path: PathBuf) -> Result<NetworkPlan> {
    use std::io::Read;
    let mut opts = fs::OpenOptions::new();
    opts.read(true);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    match opts.open(path).and_then(|f| {
        if !f.metadata()?.is_file() {
            return Err(std::io::Error::other("profile must be regular"));
        }
        let mut b = Vec::new();
        f.take(4097).read_to_end(&mut b)?;
        if b.len() > 4096 {
            return Err(std::io::Error::other("profile too large"));
        }
        Ok(b)
    }) {
        Ok(bytes) => {
            let plan: NetworkPlan = serde_json::from_slice(&bytes).map_err(|_| Error::Invalid)?;
            if !plan.valid() {
                return Err(Error::Invalid);
            }
            Ok(plan)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(NetworkPlan {
            modem_nat: true,
            ssid: "VerizonX".into(),
            channel: 6,
            country: "PH".into(),
            encryption: "wpa2".into(),
            targets: ["198.51.100.2".into(), "203.0.113.2".into()],
            ..Default::default()
        }),
        _ => Err(Error::Internal),
    }
}
pub fn save(s: &Store, n: i64, mut plan: NetworkPlan) -> Result<()> {
    if !plan.valid() {
        return Err(Error::Invalid);
    }
    if plan.version != current(s)?.version {
        return Err(Error::Conflict);
    }
    plan.version = plan.version.checked_add(1).ok_or(Error::Invalid)?;
    snapshots::atomic(
        &s.proof.with_file_name("fabric.json"),
        &serde_json::to_vec(&plan).map_err(|_| Error::Invalid)?,
    )
    .map_err(|_| Error::Internal)?;
    shop::log(&s.db, n, "Owner", "Saved isolated network profile", None)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Probe {
    server: String,
}
pub async fn probe(
    State(a): State<App>,
    h: HeaderMap,
    Json(p): Json<Probe>,
) -> Result<Json<Value>> {
    let owner = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| auth::authorized(&s.db, &owner, n))
        .await?;
    let demo = std::env::var("VX_SETUP_DEMO").as_deref() == Ok("1") && !power::available();
    let dst = match p.server.as_str() {
        "primary" if demo => "127.0.0.1:31124",
        "backup" if demo => "127.0.0.1:31125",
        "primary" if power::available() => "198.51.100.2:80",
        "backup" if power::available() => "203.0.113.2:80",
        _ => return Err(Error::Invalid),
    };
    static BUSY: Semaphore = Semaphore::const_new(1);
    let permit = BUSY.try_acquire().map_err(|_| Error::Limited)?;
    tokio::task::spawn_blocking(move || probe_server(p, dst, permit))
        .await
        .map_err(|_| Error::Internal)?
}
fn probe_server(
    p: Probe,
    dst: &str,
    permit: tokio::sync::SemaphorePermit<'_>,
) -> Result<Json<Value>> {
    let _permit = permit;
    use std::io::{Read, Write};
    let mut samples = vec![];
    let addr = dst.parse().map_err(|_| Error::Invalid)?;
    let timeout = Duration::from_millis(750);
    let mut total = 0;
    let mut elapsed = 0.;
    for index in 0..3 {
        let start = Instant::now();
        let mut conn =
            std::net::TcpStream::connect_timeout(&addr, timeout).map_err(|_| Error::Outage)?;
        samples.push(start.elapsed().as_secs_f64() * 1000.);
        conn.set_read_timeout(Some(timeout))
            .map_err(|_| Error::Internal)?;
        conn.set_write_timeout(Some(timeout))
            .map_err(|_| Error::Internal)?;
        if index == 2 {
            let start = Instant::now();
            conn.write_all(b"GET /vx-speed HTTP/1.0\r\nHost: vx.test\r\nConnection: close\r\n\r\n")
                .map_err(|_| Error::Outage)?;
            let mut buf = [0; 16384];
            let mut data = Vec::new();
            while data.len() < 1_050_000 && start.elapsed() < Duration::from_secs(3) {
                let len = conn.read(&mut buf).map_err(|_| Error::Outage)?;
                if len == 0 {
                    break;
                }
                data.extend_from_slice(&buf[..len]);
            }
            elapsed = start.elapsed().as_secs_f64();
            let offset = data
                .windows(4)
                .position(|w| w == b"\r\n\r\n")
                .ok_or(Error::Outage)?
                + 4;
            if !data.starts_with(b"HTTP/1.")
                || data.get(9..12) != Some(b"200")
                || data.len() - offset != 1048576
                || !data[offset..].iter().all(|v| *v == 88)
            {
                return Err(Error::Outage);
            }
            total = data.len() - offset;
        }
    }
    samples.sort_by(f64::total_cmp);
    Ok(Json(
        json!({"server":p.server,"tcp_ms":samples[1],"bytes":total,"mbps":total as f64*8./elapsed/1e6}),
    ))
}

#[test]
fn reader_signal_limits_and_unsupported_modes() {
    let mut p = ReaderPlan {
        board: "ESP32".into(),
        link: "wifi".into(),
        mode: "gpio".into(),
        edge: "falling".into(),
        bias: "up".into(),
        relay_low: true,
        delay: 10,
        led: true,
        quick: true,
        debounce: 20,
        notes: true,
        note_gap: 60,
        note_counts: [1, 2, 3],
    };
    assert!(p.validate().is_ok());
    p.board = "VX-USB".into();
    assert!(p.validate().is_err());
    p.mode = "serial".into();
    p.link = "lan".into();
    assert!(p.validate().is_ok());
    p.note_counts = [1, 2, 2];
    assert!(p.validate().is_err());
    p.note_counts = [1, 2, 3];
    p.note_gap = 0;
    assert!(p.validate().is_err());
}
#[test]
fn radio_and_health_settings_are_bounded() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("lab")).unwrap();
    let s = app.store.lock().unwrap();
    let mut p = current(&s).unwrap();
    assert!(p.valid());
    p.wireless_uplink = true;
    assert!(!p.valid());
    p.radio = true;
    assert!(p.valid());
    p.ssid = "bad\nname".into();
    assert!(!p.valid());
    p.ssid = "site".into();
    p.targets[0] = "127.0.0.1".into();
    assert!(!p.valid());
}

#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn render_radio(role: &str) -> Result<String> {
    use std::os::unix::fs::MetadataExt;
    let lab = fs::read_to_string("/proc/cmdline")
        .unwrap_or_default()
        .split_whitespace()
        .any(|s| s == "vx_hwsim=1");
    if !lab && !vm_disk::fixture() {
        return Err(Error::Invalid);
    }
    let p = read_plan("/etc/verizonx/.verizonx-v2-lab/fabric.json".into())?;
    if !p.radio || !matches!(role, "ap" | "wan") || (role == "wan" && !p.wireless_uplink) {
        return Err(Error::Invalid);
    }
    let path = format!("/etc/vx-{}.key", role);
    let meta = fs::symlink_metadata(&path).map_err(|_| Error::Invalid)?;
    if !meta.is_file() || meta.uid() != 0 || meta.mode() & 0o077 != 0 || meta.len() != 32 {
        return Err(Error::Invalid);
    }
    let key = fs::read_to_string(path).map_err(|_| Error::Invalid)?;
    if !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Error::Invalid);
    }
    let sae = p.encryption == "wpa3";
    let method = if sae { "SAE" } else { "WPA-PSK" };
    let pmf = if sae { 2 } else { 1 };
    let country = p.country;
    let hidden = p.hidden as u8;
    let channel = p.channel;
    if role == "ap" {
        let ssid = p
            .ssid
            .bytes()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        let bridge = if lab { "" } else { "bridge=vxlan0\n" };
        Ok(format!(
            "interface=wlan0\n{bridge}driver=nl80211\ncountry_code={country}\nhw_mode=g\nchannel={channel}\nssid2={ssid}\nignore_broadcast_ssid={hidden}\nwpa=2\nwpa_key_mgmt={method}\nrsn_pairwise=CCMP\nieee80211w={pmf}\nwpa_passphrase={key}\n"
        ))
    } else {
        // Only the isolated test ISP; no operator or public network credentials.
        let freq = 2407 + 5 * (channel as u16);
        let kind = if sae { "sae_password" } else { "psk" };
        Ok(format!(
            "country={country}\nnetwork={{\n ssid=\"VX-ISP\"\n scan_ssid=1\n scan_freq={freq}\n key_mgmt={method}\n ieee80211w={pmf}\n {kind}=\"{key}\"\n}}\n"
        ))
    }
}
