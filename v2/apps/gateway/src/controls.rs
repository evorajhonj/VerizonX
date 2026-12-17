use super::*;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Slide {
    pub text: String,
    pub tag: String,
    pub color: String,
    pub align: String,
}
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(deny_unknown_fields)]
pub struct Studio {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub icons: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layout: Option<Layout>,
    pub slides: Vec<Slide>,
    pub sounds: bool,
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Layout {
    pub first: String,
    pub radius: u8,
    pub gap: u8,
}
impl Studio {
    fn validate(&self) -> Result<()> {
        if self.layout.as_ref().is_some_and(|l| {
            !matches!(l.first.as_str(), "session" | "info")
                || l.radius > 32
                || !(8..=32).contains(&l.gap)
        }) || self.icons.len() > 6
            || self
                .icons
                .iter()
                .any(|s| s.len() != 4096 || !s.bytes().all(|b| b.is_ascii_hexdigit()))
            || self.slides.len() > 6
            || self.slides.iter().any(|s| {
                s.text.trim().is_empty()
                    || s.text.chars().count() > 120
                    || s.text
                        .chars()
                        .any(|c| c.is_control() || matches!(c, '<' | '>'))
                    || !matches!(s.tag.as_str(), "strong" | "em" | "span")
                    || !matches!(s.align.as_str(), "left" | "center" | "right")
                    || s.color.len() != 7
                    || !s.color.starts_with('#')
                    || !s.color[1..].bytes().all(|b| b.is_ascii_hexdigit())
            })
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    #[serde(default)]
    pub identity: Option<Identity>,
    #[serde(default)]
    pub studio: Option<Studio>,
    pub version: i64,
    pub manual: bool,
    pub limit: i64,
    pub idle: i64,
    pub debounce: u64,
    pub quiet: u64,
    pub brand: String,
    pub accent: String,
    pub notice: String,
    pub show_rates: bool,
    pub show_coin: bool,
    pub show_voucher: bool,
}
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Identity {
    pub subtitle: String,
    pub monogram: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub logo: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub after: String,
    pub footer: String,
    pub link: String,
    pub alarm: i64,
}
impl Identity {
    fn validate(&self) -> Result<()> {
        if self.subtitle.chars().count() > 64
            || self.footer.chars().count() > 48
            || (!self.logo.is_empty()
                && (self.logo.len() != 4096 || !self.logo.bytes().all(|b| b.is_ascii_hexdigit())))
            || !matches!(self.after.as_str(), "" | "heading" | "device" | "rates")
            || self.monogram.len() > 3
            || !self.monogram.bytes().all(|v| v.is_ascii_alphanumeric())
            || !matches!(self.link.as_str(), "" | "device" | "rates" | "heading")
            || self
                .subtitle
                .chars()
                .chain(self.footer.chars())
                .any(|c| c.is_control() || matches!(c, '<' | '>'))
            || !(0..=1800).contains(&self.alarm)
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}
pub fn policy(db: &Connection) -> Result<Policy> {
    let identity = if db.table_exists(None, "portal_identity")? {
        let raw: String = db.query_row("SELECT config FROM portal_identity", [], |r| r.get(0))?;
        let v: Identity = serde_json::from_str(&raw).map_err(|_| Error::Invalid)?;
        v.validate()?;
        Some(v)
    } else {
        None
    };
    let studio = if db.table_exists(None, "portal_studio")? {
        let raw: String = db.query_row("SELECT config FROM portal_studio WHERE id=1", [], |r| {
            r.get(0)
        })?;
        let value: Studio = serde_json::from_str(&raw).map_err(|_| Error::Invalid)?;
        value.validate()?;
        Some(value)
    } else {
        None
    };
    Ok(db.query_row("SELECT version,manual,pause_limit,idle_seconds,debounce,quiet,brand,accent,notice,show_rates,show_coin,show_voucher FROM settings",[],|r| Ok(Policy{
 identity,studio,version:r.get(0)?,manual:r.get(1)?,limit:r.get(2)?,idle:r.get(3)?,debounce:r.get(4)?,quiet:r.get(5)?,brand:r.get(6)?,accent:r.get(7)?,notice:r.get(8)?,show_rates:r.get(9)?,show_coin:r.get(10)?,show_voucher:r.get(11)?
 }))?)
}
pub fn save(db: &mut Connection, n: i64, p: Policy) -> Result<()> {
    save_named(db, n, p, "Updated pause, reader and portal settings")
}
fn save_named(db: &mut Connection, n: i64, p: Policy, detail: &str) -> Result<()> {
    if !(0..=100).contains(&p.limit)
        || !(p.idle == 0 || (30..=86400).contains(&p.idle))
        || !(10..=100).contains(&p.debounce)
        || !(150..=1000).contains(&p.quiet)
        || p.brand.trim().is_empty()
        || p.brand.chars().count() > 24
        || p.notice.chars().count() > 120
        || p.brand
            .chars()
            .chain(p.notice.chars())
            .any(char::is_control)
        || p.accent.len() != 7
        || !p.accent.starts_with('#')
        || !p.accent[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let old = policy(&tx)?;
    if let Some(v) = &p.identity {
        v.validate()?;
        let config = serde_json::to_string(v).map_err(|_| Error::Invalid)?;
        if tx.execute("UPDATE portal_identity SET config=?1 WHERE id=1", [config])? != 1 {
            return Err(Error::Conflict);
        }
    }
    if let Some(studio) = &p.studio {
        studio.validate()?;
        let config = serde_json::to_string(studio).map_err(|_| Error::Invalid)?;
        if tx.execute("UPDATE portal_studio SET config=?1 WHERE id=1", [config])? != 1 {
            return Err(Error::Internal);
        }
    }
    if (p.debounce, p.quiet) != (old.debounce, old.quiet)
        && tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL)",
            [],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(Error::Busy);
    }
    if tx.execute("UPDATE settings SET version=version+1,manual=?1,pause_limit=?2,idle_seconds=?3,debounce=?4,quiet=?5,brand=?6,accent=?7,notice=?8,show_rates=?10,show_coin=?11,show_voucher=?12 WHERE version=?9",params![p.manual,p.limit,p.idle,p.debounce,p.quiet,p.brand.trim(),p.accent,p.notice.trim(),p.version,p.show_rates,p.show_coin,p.show_voucher])?!=1{return Err(Error::Conflict)}
    shop::log(&tx, n, "Owner", detail, None)?;
    tx.commit()?;
    Ok(())
}

pub fn tick(db: &mut Connection, now: i64) -> Result<()> {
    let idle = policy(db)?.idle;
    if idle == 0 || network::held(db)? {
        return ledger::checkpoint(db, now);
    }
    let tx = db.transaction()?;
    {
        let mut q=tx.prepare("SELECT id FROM customers WHERE remaining>0 AND paused=0 AND seen<=?1 AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=customers.id AND closed IS NULL)")?;
        let ids = q
            .query_map([now - idle * 1000], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        for id in ids {
            let changed=tx.execute("UPDATE customers SET remaining=remaining-max(0,?2-checkpoint),paused=1,revision=revision+1,checkpoint=?2 WHERE id=?1 AND remaining>max(0,?2-checkpoint)",params![id,now])?;
            if changed == 1 {
                shop::log(
                    &tx,
                    now,
                    "Gateway",
                    "Auto-pause: portal inactive",
                    Some(&id),
                )?;
            }
        }
    }
    ledger::checkpoint(&tx, now)?;
    tx.commit()?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Change {
    Equipment {
        station: i64,
        version: i64,
        profile: expansion::ReaderPlan,
    },
    Rollout {
        stations: Vec<i64>,
        board: String,
        sequence: u32,
        digest: String,
    },
    Fabric {
        plan: expansion::NetworkPlan,
    },
    Vlans {
        plan: vlans::Plan,
    },
    Theme {
        prefix: String,
        revision: i64,
        source: i64,
        remove: bool,
    },
    Design {
        file: String,
        sha: String,
        version: i64,
    },
    Serial {
        policy: reader::SerialConfig,
    },
    Mapping {
        policy: reader::Mapping,
    },
    Presence {
        policy: presence::Policy,
    },
    Switching {
        locked: bool,
    },
    Cleanup {
        days: i64,
        confirm: Option<String>,
    },
    Retention {
        days: i64,
        previous: i64,
    },
    Save {
        policy: Box<Policy>,
    },
    Recover {
        source: i64,
        target: i64,
        revision: i64,
        destination_revision: i64,
    },
    Backup,
    Schedule {
        hours: u16,
        keep: Option<usize>,
    },
    Dhcp {
        edge: Option<Edge>,
        first: u8,
        #[serde(default)]
        size: Option<u8>,
        subnet: Option<String>,
        manager: Option<String>,
        minutes: u16,
    },
    Check,
    Manage {
        client: i64,
        revision: i64,
        reason: String,
        change: customers::Operation,
    },
    History {
        client: i64,
    },
}
pub(super) fn device(db: &Connection, client: i64, revision: i64) -> Result<String> {
    db.query_row("SELECT c.id FROM customers c JOIN bandwidth b ON c.id=b.customer WHERE client=?1 AND revision=?2 AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=c.id AND closed IS NULL)",params![client,revision],|r|r.get(0)).optional()?.ok_or(Error::Conflict)
}
pub fn recover(
    db: &mut Connection,
    n: i64,
    source: i64,
    target: i64,
    rev: i64,
    drev: i64,
) -> Result<()> {
    if source == target {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let from = device(&tx, source, rev)?;
    let to = device(&tx, target, drev)?;
    customers::allowed(&tx, &from)?;
    customers::allowed(&tx, &to)?;
    let (ms, pauses): (i64, i64) = tx
        .query_row(
            "SELECT remaining,pauses FROM customers WHERE id=?1 AND paused AND remaining>0",
            [&from],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or(Error::Conflict)?;
    if tx.execute("UPDATE customers SET remaining=?2,pauses=?3,paused=1,revision=revision+1,checkpoint=?4 WHERE id=?1 AND remaining=0 AND seen>=?4-120000 AND seen>0",params![to,ms,pauses,n])?!=1{return Err(Error::Conflict)}
    pricing::transfer(&tx, &from, &to)?;
    tx.execute(
        "UPDATE customers SET remaining=0,paused=0,pauses=0,revision=revision+1 WHERE id=?1",
        [&from],
    )?;
    let detail = format!("Moved {ms} ms from #{source} to #{target}");
    for c in [&from, &to] {
        shop::log(&tx, n, "Owner", &detail, Some(c))?;
    }
    tx.commit()?;
    Ok(())
}

pub async fn change(
    State(a): State<App>,
    h: HeaderMap,
    Json(c): Json<Change>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let monitor = a.reader.clone();
    let value=a.run(move|s,n|{
 auth::authorized(&s.db,&key,n)?;
 match c{
 Change::Equipment{station,version,profile}=>expansion::configure(&mut s.db,n,station,version,profile)?,
 Change::Rollout{stations,board,sequence,digest}=>expansion::rollout(&mut s.db,n,stations,board,sequence,digest)?,
 Change::Fabric{plan}=>expansion::save(s,n,plan)?,
 Change::Vlans{plan}=>vlans::save(s,n,plan)?,
 Change::Theme{prefix,revision,source,remove}=>set_theme(&mut s.db,n,&prefix,revision,source,remove)?,
 Change::Save{policy:p}=>{
 let timing=(p.debounce,p.quiet);
 save(&mut s.db,n,*p)?;
 let mut reader=monitor.lock().map_err(|_|Error::Internal)?;
 reader.timing=timing;
 }
 Change::Recover{source,target,revision,destination_revision}=>recover(&mut s.db,n,source,target,revision,destination_revision)?,
 Change::Dhcp{first,minutes,size,subnet,manager,edge}=>{
 let (_,_,_,old,access)=dhcp(s)?;
 set_dhcp(s,first,minutes,size.unwrap_or(2),subnet.unwrap_or(old),manager.unwrap_or(access),edge)?;shop::log(&s.db,n,"Owner","Updated DHCP reservations for next boot",None)?;}
 Change::Schedule{hours,keep}=>if keep.is_none(){snapshots::schedule(s,n,hours)?}else{snapshots::configure(s,n,hours,keep)?},
 Change::Backup=>return backup(s,n),
 Change::Design{file,sha,version}=>return restore_design(s,n,&file,&sha,version),
 Change::Presence{policy}=>presence::save(&mut s.db,n,policy)?,
 Change::Serial{policy}=>{
 if s.pending.is_some(){return Err(Error::Busy)}
 reader::configure(&mut s.db,n,policy,&monitor)?;
 }
 Change::Mapping{policy}=>{
 if s.pending.is_some(){return Err(Error::Busy)}
 reader::save_mapping(&mut s.db,n,policy)?;
 }
 Change::Switching{locked}=>{
 let tx=s.db.transaction()?;
 if tx.execute("UPDATE station_switch SET locked=?1 WHERE locked<>?1",[locked])?!=1{return Err(Error::Conflict)}
 shop::log(&tx,n,"Owner",if locked{"Locked station selection during paid sessions"}else{"Allowed station switching during paid sessions"},None)?;
 tx.commit()?;
 }
 Change::Cleanup{days,confirm}=>return slot_policy::cleanup(&mut s.db,&s.network,n,days,confirm),
 Change::Retention{days,previous}=>{
 if days!=0 && !(7..=3650).contains(&days){return Err(Error::Invalid)}
 let tx=s.db.transaction()?;
 if tx.execute("UPDATE activity_retention SET days=?1 WHERE days=?2",rusqlite::params![days,previous])?!=1{return Err(Error::Conflict)}
 shop::log(&tx,n,"Owner",&format!("Activity retention changed to {days} days"),None)?;
 tx.commit()?;
 }
 Change::Check=>{verify(&s.db)?;shop::log(&s.db,n,"Owner","Database check passed",None)?;}
 Change::Manage{client,revision,reason,change}=>customers::manage(&mut s.db,n,client,revision,&reason,change)?,
 Change::History{client}=>{
 let mut q=s.db.prepare("SELECT at,actor,detail FROM audit WHERE client=?1 ORDER BY id DESC LIMIT 50")?;
 let rows=q.query_map([client],|r|Ok(json!({"at":r.get::<_,i64>(0)?,"actor":r.get::<_,String>(1)?,"detail":r.get::<_,String>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
 return Ok(json!({"history":rows,"grants":customers::grants(&s.db,client,n)?}))
 }
 }
 Ok(json!({"ok":true}))
 }).await?;
    a.updates.send_replace(());
    Ok(Json(value))
}

pub(crate) fn verify(db: &Connection) -> Result<()> {
    let ok:bool=db.query_row("SELECT (SELECT user_version FROM pragma_user_version) IN (5,6,7,8,9) AND (SELECT count(*) FROM owner)=1 AND NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check) AND (SELECT quick_check FROM pragma_quick_check LIMIT 1)='ok'",[],|r|r.get(0))?;
    if !ok {
        return Err(Error::Invalid);
    }
    policy(db)?;
    Ok(())
}

pub(crate) fn backup(s: &mut Store, n: i64) -> Result<Value> {
    if s.pending.is_some()
        || s.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL)",
            [],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(Error::Busy);
    }
    let dir = s.proof.parent().ok_or(Error::Internal)?.join("backups");
    fs::create_dir_all(&dir).map_err(|_| Error::Internal)?;
    let name = format!("vx-{n}-{}.sqlite3", &random_id()[..8]);
    let path = dir.join(&name);
    ledger::checkpoint(&s.db, n)?;
    s.db.execute("VACUUM INTO ?1", [path.to_str().ok_or(Error::Internal)?])?;
    let copy = Connection::open(&path)?;
    copy.execute_batch("PRAGMA foreign_keys=ON;DELETE FROM logins;DELETE FROM owner_recovery;DELETE FROM reader_invites;UPDATE mcp_access SET digest=NULL,health=0,sales=0,seen=0,revision=revision+1;")?;
    verify(&copy)?;
    drop(copy);
    let hash = file_hash(&path)?;
    shop::log(&s.db, n, "Owner", &format!("Backup {name}"), None)?;
    Ok(json!({"file":name,"sha":hash}))
}

fn file_hash(path: &std::path::Path) -> Result<String> {
    use sha2::{Digest, Sha256};
    let mut file = fs::File::open(path).map_err(|_| Error::Internal)?;
    let mut hash = Sha256::new();
    std::io::copy(&mut file, &mut hash).map_err(|_| Error::Internal)?;
    Ok(format!("{:x}", hash.finalize()))
}

// Offline restore never replaces an existing installation.
pub fn restore(home: PathBuf, path: PathBuf, expected: &str) -> Result<()> {
    if file_hash(&path)? != expected {
        return Err(Error::Invalid);
    }
    let dir = home.join(".verizonx-v2-lab");
    fs::create_dir(&dir).map_err(|_| Error::Conflict)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))
            .map_err(|_| Error::Internal)?;
    }
    let tmp = dir.join("restore.tmp");
    fs::copy(path, &tmp).map_err(|_| Error::Internal)?;
    if file_hash(&tmp)? != expected {
        return Err(Error::Invalid);
    }
    let db = Connection::open(&tmp)?;
    db.execute_batch("PRAGMA trusted_schema=OFF;PRAGMA foreign_keys=ON;")?;
    verify(&db)?;
    db.execute("DELETE FROM logins", [])?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| Error::Internal)?
        .as_millis() as i64;
    shop::log(&db, now, "Owner", "Restored offline snapshot", None)?;
    drop(db);
    fs::rename(tmp, dir.join("lab-v2.sqlite3")).map_err(|_| Error::Internal)?;
    Ok(())
}

pub fn diagnostics(db: &Connection) -> Result<Value> {
    let mem = fs::read_to_string("/proc/meminfo").unwrap_or_default();
    let kb = |name: &str| {
        mem.lines()
            .find(|l| l.starts_with(name))
            .and_then(|l| l.split_whitespace().nth(1)?.parse::<u64>().ok())
    };
    let load = fs::read_to_string("/proc/loadavg").unwrap_or_default();
    let temperature = fs::read_to_string("/sys/class/thermal/thermal_zone0/temp")
        .ok()
        .and_then(|s| s.trim().parse::<i32>().ok())
        .filter(|t| (-50000..=150000).contains(t))
        .map(|t| f64::from(t) / 1000.);
    let model = fs::read_to_string("/sys/class/dmi/id/product_name")
        .ok()
        .map(|s| s.trim().chars().take(72).collect::<String>());
    let size: i64 = db.query_row(
        "SELECT page_count*page_size FROM pragma_page_count,pragma_page_size",
        [],
        |r| r.get(0),
    )?;
    Ok(
        json!({"kernel":fs::read_to_string("/proc/sys/kernel/osrelease").ok().map(|s|s.trim().chars().take(80).collect::<String>()),"model":model,"temperature":temperature,"arch":std::env::consts::ARCH,"total":kb("MemTotal:"),"available":kb("MemAvailable:"),"load":load.split_whitespace().next(),"bytes":size}),
    )
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
#[serde(deny_unknown_fields)]
pub struct Edge {
    portal: u8,
    ceiling: u8,
    #[serde(default)]
    sessions: u8,
    pub(crate) uplink: Option<[std::net::Ipv4Addr; 2]>,
}
impl Edge {
    fn standard() -> Self {
        Self {
            portal: 1,
            ceiling: 0,
            sessions: 0,
            uplink: None,
        }
    }
    fn validate(&self, lan: &Lan) -> Result<()> {
        if !(1..=254).contains(&self.portal)
            || (lan.0..lan.0 + lan.2).contains(&self.portal)
            || self.sessions > lan.2
            || self.ceiling > lan.2
        {
            return Err(Error::Invalid);
        }
        if let Some([ip, gw]) = self.uplink {
            let [a, b, c, d] = ip.octets();
            if !(ip.is_private() || [a, b, c] == [198, 51, 100])
                || [a, b, c] == [10, 15, 0]
                || format!("{a}.{b}.{c}") == lan.3
                || ip == gw
                || ip.octets()[..3] != gw.octets()[..3]
                || matches!(d, 0 | 255)
                || matches!(gw.octets()[3], 0 | 255)
            {
                return Err(Error::Invalid);
            }
        }
        Ok(())
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    pub fn args(&self, size: u8) -> String {
        let uplink = self
            .uplink
            .map_or_else(|| "dhcp auto".to_string(), |[ip, gw]| format!("{ip} {gw}"));
        format!(
            "{} {} {uplink} {}",
            self.portal,
            if self.ceiling == 0 {
                size
            } else {
                self.ceiling
            },
            self.sessions
        )
    }
}
fn decode_edge(raw: &str) -> Result<Edge> {
    match raw.split_whitespace().nth(5) {
        None => Ok(Edge::standard()),
        Some(token) => serde_json::from_str(token).map_err(|_| Error::Invalid),
    }
}
pub fn edge(file: &std::path::Path) -> Result<Edge> {
    match fs::read_to_string(file) {
        Ok(raw) => {
            parse_dhcp(&raw)?;
            decode_edge(&raw)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Edge::standard()),
        _ => Err(Error::Internal),
    }
}
#[test]
fn edge_profiles_validate_before_activation() {
    let raw = r#"10 60 80 10.42.0 vlan {"portal":254,"ceiling":20,"uplink":["198.51.100.1","198.51.100.2"]}"#;
    assert!(parse_dhcp(raw).is_ok());
    for bad in [
        raw.replace("254", "80"),
        raw.replace(":20", ":81"),
        raw.replace("198.51.100", "10.42.0"),
        raw.replace("100.2", "101.2"),
        raw.replace("100.2", "100.1"),
        format!("{raw} extra"),
    ] {
        assert!(parse_dhcp(&bad).is_err(), "{bad}")
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    assert_eq!(
        decode_edge(raw).unwrap().args(80),
        "254 20 198.51.100.1 198.51.100.2 0"
    );
}
pub type Lan = (u8, u16, u8, String, String);
pub fn defaults() -> Lan {
    (2, 10, 8, "192.0.2".into(), "vlan".into())
}
pub fn dhcp(s: &Store) -> Result<Lan> {
    match fs::read_to_string(s.proof.with_file_name("dhcp.conf")) {
        Ok(data) => parse_dhcp(&data),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(defaults()),
        _ => Err(Error::Internal),
    }
}

pub fn parse_dhcp(s: &str) -> Result<Lan> {
    let mut f = s.split_whitespace();
    let first = f
        .next()
        .and_then(|x| x.parse::<u8>().ok())
        .ok_or(Error::Invalid)?;
    let minutes = f
        .next()
        .and_then(|x| x.parse::<u16>().ok())
        .ok_or(Error::Invalid)?;
    let size = f
        .next()
        .unwrap_or("2")
        .parse::<u8>()
        .map_err(|_| Error::Invalid)?;
    let prefix = f.next().unwrap_or("192.0.2");
    let manager = f.next().unwrap_or("vlan").to_ascii_lowercase();
    let addr = format!("{prefix}.0")
        .parse::<std::net::Ipv4Addr>()
        .map_err(|_| Error::Invalid)?;
    if !(addr.is_private() || prefix == "192.0.2")
        || prefix == "10.15.0"
        || (manager != "vlan" && !setup::valid(&manager))
    {
        return Err(Error::Invalid);
    }
    if !(2..=128).contains(&size)
        || first.checked_add(size).is_none()
        || f.nth(1).is_some()
        || !(2..=253).contains(&first)
        || !(2..=1440).contains(&minutes)
    {
        return Err(Error::Invalid);
    }
    let lan = (first, minutes, size, prefix.into(), manager);
    decode_edge(s)?.validate(&lan)?;
    Ok(lan)
}

fn set_dhcp(
    s: &Store,
    first: u8,
    minutes: u16,
    size: u8,
    subnet: String,
    manager: String,
    custom: Option<Edge>,
) -> Result<()> {
    use std::io::Write;
    if subnet.is_empty()
        || manager.is_empty()
        || subnet.contains(char::is_whitespace)
        || manager.contains(char::is_whitespace)
    {
        return Err(Error::Invalid);
    }
    let profile = custom.unwrap_or(edge(&s.proof.with_file_name("dhcp.conf"))?);
    let json = serde_json::to_string(&profile).map_err(|_| Error::Invalid)?;
    let data = format!("{first} {minutes} {size} {subnet} {manager} {json}\n");
    access::validate(s, &parse_dhcp(&data)?)?;
    vlans::current(s)?.render(&subnet, profile.uplink)?;
    let tmp = s.proof.with_file_name(format!("dhcp-{}.tmp", random_id()));
    let mut f = fs::File::create_new(&tmp).map_err(|_| Error::Internal)?;
    f.write_all(data.as_bytes())
        .and_then(|_| f.sync_all())
        .map_err(|_| Error::Internal)?;
    fs::rename(tmp, s.proof.with_file_name("dhcp.conf")).map_err(|_| Error::Internal)
}

fn snapshot_path(s: &Store, name: &str) -> Result<PathBuf> {
    let stem = name
        .strip_prefix("vx-")
        .and_then(|x| x.strip_suffix(".sqlite3"))
        .ok_or(Error::Invalid)?;
    let (time, id) = stem.split_once('-').ok_or(Error::Invalid)?;
    if time.parse::<u64>().is_err() || id.len() != 8 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Error::Invalid);
    }
    let dir = s.proof.parent().ok_or(Error::Internal)?.join("backups");
    let path = dir.join(name);
    if !dir.symlink_metadata().is_ok_and(|m| m.is_dir())
        || !path
            .symlink_metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= 64 * 1024 * 1024)
    {
        return Err(Error::Invalid);
    }
    Ok(path)
}

fn restore_design(s: &mut Store, n: i64, file: &str, sha: &str, version: i64) -> Result<Value> {
    let path = snapshot_path(s, file)?;
    if file_hash(&path)? != sha {
        return Err(Error::Invalid);
    }
    let db = Connection::open_with_flags(&path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    db.execute_batch("PRAGMA trusted_schema=OFF")?;
    verify(&db)?;
    let saved = policy(&db)?;
    let mut current = policy(&s.db)?;
    if current.version != version {
        return Err(Error::Conflict);
    }
    current.brand = saved.brand;
    current.accent = saved.accent;
    current.notice = saved.notice;
    current.identity = Some(saved.identity.ok_or(Error::Invalid)?);
    current.studio = Some(saved.studio.ok_or(Error::Invalid)?);
    drop(db);
    let rollback = backup(s, n)?;
    save_named(
        &mut s.db,
        n,
        current,
        &format!("Restored portal design from {file}"),
    )?;
    Ok(rollback)
}

pub async fn download(
    State(a): State<App>,
    h: HeaderMap,
    Path(name): Path<String>,
) -> Result<Response> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let data = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            let path = snapshot_path(s, &name)?;
            shop::log(&s.db, n, "Owner", "Downloaded database snapshot", None)?;
            fs::read(path).map_err(|_| Error::Internal)
        })
        .await?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, "attachment"),
        ],
        data,
    )
        .into_response())
}

#[test]
fn dhcp_bounds() {
    assert!(parse_dhcp("20 15 128 10.44.0 02:00:00:00:00:02").is_ok());
    assert_eq!(
        parse_dhcp("253 1440\n"),
        Ok((253, 1440, 2, "192.0.2".into(), "vlan".into()))
    );
    for bad in [
        "2 5 129",
        "2 10 5 10.15.0 vlan",
        "2 10 8 8.8.8 vlan",
        "2 10 8 10.2.1 bad",
        "250 15 6",
        "1 30",
        "254 15",
        "2 1",
        "2 1441",
        "3 10 extra",
        "2; 10",
    ] {
        assert!(parse_dhcp(bad).is_err());
    }
}

#[test]
fn studio_is_atomic_and_constrained() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let mut draft = policy(&db).unwrap();
    draft.identity = Some(Identity {
        subtitle: "Corner shop".into(),
        monogram: "VX".into(),
        logo: "f80f".repeat(1024),
        after: "device".into(),
        footer: "My device".into(),
        link: "device".into(),
        alarm: 60,
    });
    draft.studio = Some(Studio {
        icons: vec!["c12f".repeat(1024)],
        layout: Some(Layout {
            first: "info".into(),
            radius: 8,
            gap: 12,
        }),
        sounds: true,
        slides: vec![Slide {
            text: "Welcome".into(),
            tag: "strong".into(),
            color: "#441199".into(),
            align: "left".into(),
        }],
    });
    save(&mut db, 1, draft.clone()).unwrap();
    draft.studio.as_mut().unwrap().slides.clear();
    assert!(save(&mut db, 2, draft).is_err());
    let mut updated = policy(&db).unwrap();
    assert_eq!(updated.studio.as_ref().unwrap().slides[0].text, "Welcome");
    let mut bad = updated.clone();
    bad.identity.as_mut().unwrap().logo = "not pixels".into();
    assert!(save(&mut db, 3, bad).is_err());
    let mut bad = updated.clone();
    bad.identity.as_mut().unwrap().after = "https://example.org".into();
    assert!(save(&mut db, 3, bad).is_err());
    let mut bad = updated.clone();
    bad.identity.as_mut().unwrap().link = "javascript:example".into();
    assert!(save(&mut db, 3, bad).is_err());
    updated.studio.as_mut().unwrap().slides[0].tag = "iframe".into();
    assert!(save(&mut db, 3, updated).is_err());
    ledger::initialize(&mut db, 4).unwrap();
    let view = ledger::view(&db, "example", 5);
    assert!(view.is_err());
    db.execute(
        "INSERT INTO customers(id,checkpoint) VALUES('example',5)",
        [],
    )
    .unwrap();
    let view = ledger::view(&db, "example", 5).unwrap();
    assert_eq!(view["identity"]["monogram"], "VX");
    assert_eq!(view["identity"]["alarm"], 60);
    assert_eq!(view["identity"]["after"], "device");
    let mut data = view;
    let mut headers = HeaderMap::new();
    crate::cache_logo(&mut data, &headers);
    assert_eq!(data["identity"]["logo"].as_str().unwrap().len(), 4096);
    headers.insert(
        "x-vx-logo",
        data["logo_id"].as_str().unwrap().parse().unwrap(),
    );
    crate::cache_logo(&mut data, &headers);
    assert!(data["identity"].get("logo").is_none());
    assert_eq!(data["studio"]["icons"][0].as_str().unwrap().len(), 4096);
    headers.insert(
        "x-vx-media",
        data["media_id"].as_str().unwrap().parse().unwrap(),
    );
    crate::cache_logo(&mut data, &headers);
    assert!(data["studio"].get("icons").is_none());
    assert_eq!(policy(&db).unwrap().studio.unwrap().slides[0].tag, "strong");
}

#[cfg(all(test, feature = "vm-router", target_os = "linux"))]
#[test]
fn disconnected_guest_static_route_and_pool() {
    if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
        return;
    }
    assert!(crate::vm_disk::fixture() && !std::path::Path::new("/sys/class/net/eth0").exists());
    let init = include_str!("../../../tools/vm-init");
    let lines = init
        .lines()
        .filter(|s| {
            s.contains("/etc/vx-dns.conf")
                || s.contains("2.$portal/")
                || s.contains("s/192[.]0[.]2[.]/$prefix./")
                || s.contains("ip addr replace")
                || s.contains("ip route replace default")
        })
        .collect::<Vec<_>>()
        .join("\n");
    let script = lines
        .replace("/etc/vx-dns.conf", "/tmp/edge.in")
        .replace("/tmp/vx-active.conf", "/tmp/edge.out")
        .replace("/tmp/vx-active.nft", "/tmp/edge.nft")
        .replace("vxwan0", "lo")
        .replace("default via", "table 199 default via");
    fs::write(
        "/tmp/edge.in",
        include_str!("../../../tools/dnsmasq.lab.conf"),
    )
    .unwrap();
    let test = r#"set -eu
trap 'ip route flush table 199 2>/dev/null || true; ip addr del 198.51.100.1/24 dev lo 2>/dev/null || true' EXIT
touch /tmp/edge.nft
prefix=10.42.0 first=3 second=4 last=82 minutes=60 ceiling=17 portal=254
uplink=198.51.100.1 router=198.51.100.2
SCRIPT
ip route show table 199 | grep -F 'via 198.51.100.2'
grep -Fx 'dhcp-lease-max=17' /tmp/edge.out
grep -Fx 'dhcp-range=10.42.0.3,10.42.0.82,255.255.255.0,60m' /tmp/edge.out
grep -Fx 'host-record=portal.vx.test,10.42.0.254' /tmp/edge.out
grep -Fx 'dhcp-option=option:router,10.42.0.254' /tmp/edge.out
dnsmasq --test -C /tmp/edge.out
"#;
    let output = std::process::Command::new("/bin/sh")
        .args(["-c", &test.replace("SCRIPT", &script)])
        .output()
        .unwrap();
    assert!(output.status.success(), "{output:?}");
}

pub fn themes(db: &Connection) -> Result<Value> {
    let mut q = db.prepare(
        "SELECT prefix,version,json_extract(design,'$.brand') FROM network_themes ORDER BY prefix",
    )?;
    let list=q.query_map([],|r|Ok(json!({"prefix":r.get::<_,String>(0)?,"revision":r.get::<_,i64>(1)?,"brand":r.get::<_,String>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({"active":network::prefix(),"list":list}))
}
fn set_theme(
    db: &mut Connection,
    n: i64,
    prefix: &str,
    revision: i64,
    source: i64,
    remove: bool,
) -> Result<()> {
    if prefix.contains(char::is_whitespace)
        || parse_dhcp(&format!("2 10 2 {prefix} vlan"))?.3 != prefix
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    if remove {
        if tx.execute(
            "DELETE FROM network_themes WHERE prefix=?1 AND version=?2",
            params![prefix, revision],
        )? != 1
        {
            return Err(Error::Conflict);
        }
    } else {
        let design = policy(&tx)?;
        if design.version != source {
            return Err(Error::Conflict);
        }
        let raw = serde_json::to_string(&design).map_err(|_| Error::Invalid)?;
        if tx.execute("INSERT INTO network_themes SELECT ?1,?2+1,?3 WHERE (?2=0 AND (SELECT count(*) FROM network_themes)<16) OR EXISTS(SELECT 1 FROM network_themes WHERE prefix=?1 AND version=?2)
        ON CONFLICT(prefix) DO UPDATE SET version=excluded.version,design=excluded.design WHERE network_themes.version=?2",params![prefix,revision,raw])?!=1{return Err(Error::Conflict)}
    }
    log_theme(&tx, n, prefix, remove)?;
    tx.commit()?;
    Ok(())
}
fn log_theme(db: &Connection, n: i64, prefix: &str, remove: bool) -> Result<()> {
    let verb = if remove { "Removed" } else { "Published" };
    shop::log(
        db,
        n,
        "Owner",
        &format!("{verb} portal theme for {prefix}.0/24"),
        None,
    )
}
pub fn theme_for(db: &Connection, prefix: &str, current: &mut Policy) -> Result<()> {
    let Some(raw) = db
        .query_row(
            "SELECT design FROM network_themes WHERE prefix=?1",
            [prefix],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    else {
        return Ok(());
    };
    let saved: Policy = serde_json::from_str(&raw).map_err(|_| Error::Invalid)?;
    if let Some(v) = &saved.identity {
        v.validate()?
    }
    if let Some(v) = &saved.studio {
        v.validate()?
    }
    current.brand = saved.brand;
    current.notice = saved.notice;
    current.accent = saved.accent;
    current.identity = saved.identity;
    current.studio = saved.studio;
    Ok(())
}
#[test]
fn theme_is_bound_to_prefix_not_customer_or_station() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let mut original = policy(&db).unwrap();
    original.brand = "West".into();
    save(&mut db, 1, original).unwrap();
    let mut second = policy(&db).unwrap();
    let version = second.version;
    set_theme(&mut db, 2, "10.1.0", 0, version, false).unwrap();
    assert!(set_theme(&mut db, 3, "10.1.0", 0, version, false).is_err());
    assert!(set_theme(&mut db, 3, "10.15.0", 0, version, false).is_err());
    second.brand = "East".into();
    second.manual = false;
    save(&mut db, 4, second).unwrap();
    ledger::initialize(&mut db, 5).unwrap();
    let mut live = policy(&db).unwrap();
    theme_for(&db, "10.2.0", &mut live).unwrap();
    assert_eq!(live.brand, "East");
    theme_for(&db, "10.1.0", &mut live).unwrap();
    assert_eq!(live.brand, "West");
    assert!(!live.manual);
    set_theme(&mut db, 6, "10.1.0", 1, version, true).unwrap();
    assert!(themes(&db).unwrap()["list"].as_array().unwrap().is_empty());
}
