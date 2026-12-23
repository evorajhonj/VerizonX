//! Owner-only hardware discovery. Saving roles never changes the host network.
use super::*;
use serde::{Deserialize, Serialize};
use std::path::Path as DiskPath;

const LAN: &str = "02:56:58:00:00:01";
const WAN: &str = "02:56:58:00:00:02";
#[derive(Serialize, Clone, Debug)]
struct Port {
    name: String,
    mac: String,
    usb: bool,
    link: bool,
    driver: String,
}

fn read(path: PathBuf) -> String {
    fs::read_to_string(path)
        .unwrap_or_default()
        .trim()
        .to_string()
}
fn driver(path: &DiskPath) -> String {
    fs::read_link(path.join("driver"))
        .ok()
        .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
        .unwrap_or_default()
}
pub(crate) fn valid(mac: &str) -> bool {
    mac.len() == 17
        && mac != "00:00:00:00:00:00"
        && mac.split(':').count() == 6
        && mac
            .split(':')
            .all(|part| part.len() == 2 && part.bytes().all(|x| x.is_ascii_hexdigit()))
        && u8::from_str_radix(&mac[..2], 16).is_ok_and(|x| x & 1 == 0)
}
fn ports(root: &DiskPath) -> Vec<Port> {
    let mut ports = Vec::new();
    for entry in fs::read_dir(root.join("net"))
        .into_iter()
        .flatten()
        .flatten()
    {
        let p = entry.path();
        if entry.file_name() == "vxmgmt0"
            || matches!(
                read(p.join("address")).as_str(),
                "02:56:58:00:00:04" | "02:56:58:00:00:05"
            )
            || p.join("wireless").exists()
            // mac80211 devices may expose only phy80211, even after renaming.
            || p.join("phy80211").exists()
            || read(p.join("type")) != "1"
        {
            continue;
        }
        let Ok(device) = p.join("device").canonicalize() else {
            continue;
        };
        let mac = read(p.join("address")).to_ascii_lowercase();
        // Never pin a randomized, cloned or administrator-replaced address.
        if read(p.join("addr_assign_type")) != "0" || !valid(&mac) {
            continue;
        }
        let usb = device.ancestors().any(|x| x.join("idVendor").is_file());
        ports.push(Port {
            name: if entry.file_name() == "vxport0"
                && p.join("master")
                    .canonicalize()
                    .is_ok_and(|m| m.ends_with("vxlan0"))
            {
                "vxlan0".into()
            } else {
                entry.file_name().to_string_lossy().into_owned()
            },
            mac,
            usb,
            link: read(p.join("carrier")) == "1",
            driver: driver(&device),
        });
    }
    ports.sort_by_key(|p| (p.usb, p.mac.clone()));
    ports
}
fn adapters(root: &DiskPath) -> std::collections::BTreeMap<String, &'static str> {
    let mut paths = std::collections::BTreeMap::new();
    for entry in fs::read_dir(root.join("tty"))
        .into_iter()
        .flatten()
        .flatten()
    {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name
            .strip_prefix("ttyUSB")
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|x| x.is_ascii_digit()))
        {
            continue;
        }
        if let Ok(device) = entry.path().join("device").canonicalize()
            && let Some(label) = device
                .ancestors()
                .take(4)
                .find_map(|p| match driver(p).as_str() {
                    "cp210x" => Some("CP210x"),
                    "ch341" | "ch341-uart" => Some("CH340/CH341"),
                    "pl2303" => Some("PL2303"),
                    "ftdi_sio" => Some("FTDI"),
                    _ => None,
                })
        {
            paths.insert(format!("/dev/{name}"), label);
        }
    }
    paths
}
fn readers(root: &DiskPath) -> Vec<String> {
    adapters(root).into_keys().collect()
}
pub fn serial_adapters() -> std::collections::BTreeMap<String, &'static str> {
    adapters(DiskPath::new("/sys/class"))
}
pub fn serial_ports() -> Vec<String> {
    readers(DiskPath::new("/sys/class"))
}
pub fn selected_reader(port: &str) -> Option<PathBuf> {
    select_reader(serial_ports(), port)
}
fn select_reader(paths: Vec<String>, port: &str) -> Option<PathBuf> {
    if port == "auto" {
        (paths.len() == 1).then(|| PathBuf::from(&paths[0]))
    } else {
        paths.into_iter().find(|p| p == port).map(PathBuf::from)
    }
}
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Roles {
    wan: String,
    lan: String,
    version: u64,
}
fn suggested(ports: &[Port]) -> Option<Roles> {
    if ports.len() != 2 || ports[0].mac == ports[1].mac {
        return None;
    }
    let (a, b) = (&ports[0], &ports[1]);
    let (wan, lan) = if (a.mac == LAN && b.mac == WAN) || (a.usb && !b.usb) {
        (b, a)
    } else if (a.mac == WAN && b.mac == LAN) || (!a.usb && b.usb) {
        (a, b)
    } else {
        return None;
    };
    Some(Roles {
        wan: wan.mac.clone(),
        lan: lan.mac.clone(),
        version: 0,
    })
}
fn matches_ports(ports: &[Port], r: &Roles) -> bool {
    r.wan != r.lan
        && [&r.wan, &r.lan]
            .into_iter()
            .all(|mac| valid(mac) && ports.iter().filter(|x| &x.mac == mac).count() == 1)
}
pub(crate) fn on_appliance() -> bool {
    #[cfg(feature = "appliance")]
    { crate::vm_disk::appliance() }
    #[cfg(not(feature = "appliance"))]
    { false }
}
fn inventory() -> Vec<Port> {
    if std::env::var("VX_SETUP_DEMO").as_deref() == Ok("1")
        && !on_appliance()
        && std::env::var("VX_VM").as_deref() != Ok("1")
    {
        return [
            (WAN, "eth0", "e1000e", false),
            (LAN, "eth1", "ax88179_178a", true),
        ]
        .map(|(mac, name, driver, usb)| Port {
            name: name.into(),
            mac: mac.into(),
            usb,
            link: true,
            driver: driver.into(),
        })
        .to_vec();
    }
    ports(DiskPath::new("/sys/class"))
}
fn path(store: &Store) -> PathBuf {
    store.proof.with_file_name("ports.conf")
}
fn saved(path: &DiskPath) -> Result<Option<Roles>> {
    let s = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        _ => return Err(Error::Internal),
    };
    let fields: Vec<_> = s.split_whitespace().collect();
    match fields.as_slice() {
        [wan, lan, v] if valid(wan) && valid(lan) && wan != lan => Ok(Some(Roles {
            wan: wan.to_string(),
            lan: lan.to_string(),
            version: v.parse().map_err(|_| Error::Invalid)?,
        })),
        _ => Err(Error::Invalid),
    }
}
fn store(path: &DiskPath, r: &Roles) -> Result<()> {
    use std::io::Write;
    let temp = path.with_file_name(format!("ports-{}.tmp", random_id()));
    let mut f = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| Error::Internal)?;
    writeln!(f, "{} {} {}", r.wan, r.lan, r.version).map_err(|_| Error::Internal)?;
    f.sync_all().map_err(|_| Error::Internal)?;
    drop(f);
    fs::rename(temp, path).map_err(|_| Error::Internal)?;
    #[cfg(unix)]
    fs::File::open(path.parent().ok_or(Error::Internal)?)
        .and_then(|d| d.sync_all())
        .map_err(|_| Error::Internal)?;
    Ok(())
}
#[cfg(target_os = "linux")]
fn storage(dir: &DiskPath) -> Value {
    use std::os::unix::ffi::OsStrExt;
    let Ok(name) = std::ffi::CString::new(dir.as_os_str().as_bytes()) else {
        return Value::Null;
    };
    let mut stats = std::mem::MaybeUninit::<libc::statvfs64>::uninit();
    // SAFETY: the path remains valid and the structure is read only on syscall success.
    unsafe {
        if libc::statvfs64(name.as_ptr(), stats.as_mut_ptr()) != 0 {
            return Value::Null;
        }
        let st = stats.assume_init();
        let size = st.f_frsize as u128;
        json!({"total":(size*st.f_blocks as u128/1048576) as u64,"free":(size*st.f_bavail as u128/1048576) as u64})
    }
}
#[cfg(not(target_os = "linux"))]
fn storage(_dir: &DiskPath) -> Value {
    Value::Null
}
pub async fn get_info(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move|s,n|{
 auth::authorized(&s.db,&key,n)?;
 let ports=inventory();
 let roles=saved(&path(s))?;
 let previous=saved(&s.proof.with_file_name("ports.previous")).ok().flatten()
   .filter(|old|matches_ports(&ports,old)&&roles.as_ref().is_some_and(|r|old.version.checked_add(1)==Some(r.version)&&(r.wan!=old.wan||r.lan!=old.lan)));
 let missing=roles.as_ref().is_some_and(|r|!matches_ports(&ports,r));
 let pending=roles.as_ref().is_some_and(|r|ports.iter().any(|p|(p.name=="vxlan0"&&p.mac!=r.lan)||(p.name=="vxwan0"&&p.mac!=r.wan)));
 let vm=on_appliance() || std::env::var("VX_VM").as_deref()==Ok("1");
 Ok(Json(json!({"locale":locale(&s.db)?,"previous":previous,"ports":ports,"suggested":suggested(&ports),"saved":roles,"missing":missing,"pending":pending,
 "vm":vm,"demo":!vm&&std::env::var("VX_SETUP_DEMO").as_deref()==Ok("1"),
 "storage":storage(s.proof.parent().ok_or(Error::Internal)?),"readers":readers(DiskPath::new("/sys/class"))})))
 }).await
}
fn guard_pending(file: &DiskPath, current: Option<&Roles>) -> Result<()> {
    // A second save must not replace the rollback profile before confirmation.
    if let Some(trial) = saved(&file.with_file_name("ports.trial"))?
        && Some(&trial) == current
    {
        return Err(Error::Conflict);
    }
    Ok(())
}

pub async fn save(
    State(a): State<App>,
    h: HeaderMap,
    Json(mut r): Json<Roles>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        if !matches_ports(&inventory(), &r) {
            return Err(Error::Invalid);
        }
        let file = path(s);
        let old = saved(&file)?;
        if old.as_ref().map_or(0, |r| r.version) != r.version {
            return Err(Error::Conflict);
        }
        if power::available() {
            guard_pending(&file, old.as_ref())?;
        }
        r.version = r.version.checked_add(1).ok_or(Error::Invalid)?;
        if let Some(last) = old.or_else(|| suggested(&inventory())) {
            store(&s.proof.with_file_name("ports.previous"), &last)?;
        }
        if power::available() {
            let marker = s.proof.with_file_name("ports.trial");
            if let Some(last) = saved(&s.proof.with_file_name("ports.previous"))?
                && (last.wan != r.wan || last.lan != r.lan)
            {
                store(&marker, &r)?;
            }
        }
        store(&file, &r)?;
        shop::log(
            &s.db,
            n,
            "Owner",
            "Saved WAN and hotspot LAN hardware identities",
            None,
        )?;
        Ok(Json(json!({"saved":true})))
    })
    .await
}

#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn activation() -> std::io::Result<(String, String, controls::Lan)> {
    use std::io::Error as Io;
    if !crate::vm_disk::router() {
        return Err(Io::other("not a VM"));
    }
    let root = DiskPath::new("/etc/verizonx/.verizonx-v2-lab");
    let list = ports(DiskPath::new("/sys/class"));
    let profile = saved(&root.join("ports.conf"))
        .map_err(|_| Io::other("bad assignments"))?
        .or_else(|| suggested(&list))
        .ok_or_else(|| Io::other("ambiguous interfaces"))?;
    if !matches_ports(&list, &profile) {
        return Err(Io::other("assigned NIC missing"));
    }
    let name = |mac: &str| {
        list.iter()
            .find(|p| {
                p.mac == mac
                    && p.name
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"_-.".contains(&c))
            })
            .map(|p| p.name.clone())
            .ok_or_else(|| Io::other("invalid interface"))
    };
    let plan = match fs::read_to_string(root.join("dhcp.conf")) {
        Ok(text) => controls::parse_dhcp(&text).map_err(|_| Io::other("invalid DHCP settings"))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => controls::defaults(),
        Err(e) => return Err(e),
    };
    Ok((name(&profile.wan)?, name(&profile.lan)?, plan))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn radios_are_not_ethernet_candidates() {
        let tmp = tempfile::tempdir().unwrap();
        for (name, last) in [("eth0", 1), ("eth1", 2), ("wlan0", 3), ("vxwan1", 4)] {
            let p = tmp.path().join("net").join(name);
            fs::create_dir_all(p.join("device")).unwrap();
            fs::write(p.join("type"), "1").unwrap();
            fs::write(p.join("addr_assign_type"), "0").unwrap();
            fs::write(p.join("address"), format!("02:56:58:11:00:{last:02x}")).unwrap();
            if last > 2 {
                fs::create_dir(p.join("phy80211")).unwrap();
            }
        }
        let found = ports(tmp.path());
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|p| p.name.starts_with("eth")));
    }
    #[test]
    fn port_selection_and_recovery() {
        let p = |mac: &str, usb| Port {
            name: "eth0".into(),
            mac: mac.into(),
            usb,
            link: false,
            driver: String::new(),
        };
        let a = p("00:11:22:33:44:55", false);
        let b = p("00:11:22:33:44:56", true);
        let ports = [b.clone(), a.clone()];
        let mut r = suggested(&ports).unwrap();
        assert_eq!(r.wan, a.mac);
        assert!(suggested(&[a.clone(), p("00:11:22:33:44:57", false)]).is_none());
        assert!(matches_ports(&ports, &r));
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("ports.conf");
        std::mem::swap(&mut r.wan, &mut r.lan);
        store(&file, &r).unwrap();
        assert_eq!(saved(&file).unwrap(), Some(r.clone()));
        assert!(!matches_ports(std::slice::from_ref(&a), &r));
        r.lan = r.wan.clone();
        assert!(!matches_ports(&ports, &r));
    }
    #[cfg(unix)]
    #[test]
    fn cp210x_scan_uses_bound_driver() {
        let dir = tempfile::tempdir().unwrap();
        let d = dir.path().join("tty/ttyUSB4/device");
        fs::create_dir_all(&d).unwrap();
        std::os::unix::fs::symlink("/fixture/cp210x", d.join("driver")).unwrap();
        assert_eq!(readers(dir.path()), ["/dev/ttyUSB4"]);
        assert!(select_reader(readers(dir.path()), "auto").is_some());
        for (n, chip) in ["ch341-uart", "ftdi_sio", "pl2303", "unknown", "ch341"]
            .iter()
            .enumerate()
        {
            let d = dir.path().join(format!("tty/ttyUSB{}/device", n + 5));
            fs::create_dir_all(&d).unwrap();
            std::os::unix::fs::symlink(format!("/fixture/{chip}"), d.join("driver")).unwrap();
        }
        let found = adapters(dir.path());
        assert_eq!(found.len(), 5);
        assert_eq!(found["/dev/ttyUSB5"], "CH340/CH341");
        assert_eq!(found["/dev/ttyUSB6"], "FTDI");
        assert_eq!(found["/dev/ttyUSB7"], "PL2303");
        assert!(select_reader(readers(dir.path()), "auto").is_none());
        assert!(select_reader(readers(dir.path()), "/dev/ttyUSB6").is_some());
        assert!(select_reader(readers(dir.path()), "/dev/ttyUSB8").is_none());
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Locale {
    revision: i64,
    language: String,
    currency: String,
    zone: String,
    hostname: String,
}
pub fn locale(db: &Connection) -> Result<Value> {
    Ok(db.query_row("SELECT revision,language,currency,zone,hostname FROM site_locale WHERE id=1",[],|r|Ok(json!({
        "revision":r.get::<_,i64>(0)?,"language":r.get::<_,String>(1)?,"currency":r.get::<_,String>(2)?,
        "zone":r.get::<_,String>(3)?,"hostname":r.get::<_,String>(4)?
    })))?)
}
pub(crate) fn valid_label(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 48
        && !name.starts_with('-')
        && !name.ends_with('-')
        && name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub(crate) fn apply_label(s: &Store, n: i64) -> Result<()> {
    if power::available() {
        let name: String =
            s.db.query_row("SELECT hostname FROM site_locale WHERE id=1", [], |r| {
                r.get(0)
            })?;
        if net_lab::appliance::send_label(&name).is_err() {
            shop::log(
                &s.db,
                n,
                "System",
                "Site hostname saved; VM apply deferred until restart",
                None,
            )?;
        }
    }
    Ok(())
}
fn configure_locale(db: &mut Connection, n: i64, p: Locale) -> Result<Value> {
    if !matches!(p.language.as_str(), "en" | "fil")
        || !matches!(p.currency.as_str(), "PHP" | "PHP-code")
        || !matches!(p.zone.as_str(), "Asia/Manila" | "UTC")
        || !valid_label(&p.hostname)
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    if tx.execute("UPDATE site_locale SET language=?1,currency=?2,zone=?3,hostname=?4,revision=revision+1 WHERE revision=?5",
      rusqlite::params![p.language,p.currency,p.zone,p.hostname,p.revision])?!=1{return Err(Error::Conflict)}
    shop::log(
        &tx,
        n,
        "Owner",
        "Updated display language, currency format, report clock and site name",
        None,
    )?;
    let result = locale(&tx)?;
    tx.commit()?;
    Ok(result)
}
pub async fn set_locale(
    State(a): State<App>,
    h: HeaderMap,
    Json(p): Json<Locale>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let result = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            let updated = configure_locale(&mut s.db, n, p)?;
            #[cfg(all(feature = "vm-router", target_os = "linux"))]
            apply_label(s, n)?;
            Ok(updated)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(result))
}
#[test]
fn site_report_midnight_and_revision() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let prefs = || Locale {
        revision: 0,
        language: "fil".into(),
        currency: "PHP-code".into(),
        zone: "UTC".into(),
        hostname: "branch-2".into(),
    };
    let when = 18 * 3600000;
    assert_eq!(
        shop::report(&db, when).unwrap()["daily"][0]["at"],
        16 * 3600000
    );
    configure_locale(&mut db, when, prefs()).unwrap();
    assert!(configure_locale(&mut db, when, prefs()).is_err());
    ledger::initialize(&mut db, when).unwrap();
    let first = &shop::report(&db, when).unwrap()["daily"][0];
    assert_eq!(first["at"], 0);
    assert_eq!(first["locale"]["hostname"], "branch-2");
}

#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
fn active_trial(file: &DiskPath, ports: &[Port]) -> Result<Option<Roles>> {
    let Some(t) = saved(&file.with_file_name("ports.trial"))? else {
        return Ok(None);
    };
    if saved(file)?.as_ref() != Some(&t)
        || !ports.iter().any(|p| p.name == "vxlan0" && p.mac == t.lan)
        || !ports.iter().any(|p| p.name == "vxwan0" && p.mac == t.wan)
    {
        return Ok(None);
    }
    Ok(Some(t))
}
#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
fn complete_trial(file: &DiskPath, ports: &[Port], trial: &Roles, confirmed: bool) -> Result<bool> {
    if active_trial(file, ports)?.as_ref() != Some(trial) {
        return Ok(false);
    }
    if !confirmed {
        let mut prior = saved(&file.with_file_name("ports.previous"))?.ok_or(Error::Conflict)?;
        if !matches_ports(ports, &prior) || prior.version.checked_add(1) != Some(trial.version) {
            return Err(Error::Conflict);
        }
        prior.version = trial.version.checked_add(1).ok_or(Error::Conflict)?;
        store(file, &prior)?;
    }
    fs::remove_file(file.with_file_name("ports.trial")).map_err(|_| Error::Internal)?;
    Ok(true)
}
pub fn confirm_trial(s: &Store, n: i64) -> Result<()> {
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    if power::available() {
        let file = path(s);
        if file.with_file_name("ports.trial").exists() {
            let list = inventory();
            if let Some(t) = active_trial(&file, &list)?
                && complete_trial(&file, &list, &t, true)?
            {
                shop::log(
                    &s.db,
                    n,
                    "Owner",
                    "Confirmed port assignment over management HTTPS",
                    None,
                )?;
            }
        }
    }
    let _ = (s, n);
    Ok(())
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn watch_ports(app: App) {
    if !power::available() {
        return;
    }
    tokio::spawn(async move {
        let Ok(Some(t)) = app.run(|s, _| active_trial(&path(s), &inventory())).await else {
            return;
        };
        tokio::time::sleep(Duration::from_secs(300)).await;
        let _ = app
            .run(move |s, n| {
                if complete_trial(&path(s), &inventory(), &t, false)? {
                    shop::log(
                        &s.db,
                        n,
                        "System",
                        "No management confirmation; previous port roles restored for next boot",
                        None,
                    )?;
                    if let Err(error) = calendar::reboot(s, n) {
                        shop::log(
                            &s.db,
                            n,
                            "System",
                            "Automatic port recovery reboot deferred",
                            None,
                        )?;
                        return Err(error);
                    }
                }
                Ok(())
            })
            .await;
    });
}
#[test]
fn trial_revert_requires_matching_active_ports() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("ports.conf");
    let port = |name: &str, mac: &str| Port {
        name: name.into(),
        mac: mac.into(),
        link: true,
        usb: false,
        driver: "test".into(),
    };
    let old = Roles {
        wan: WAN.into(),
        lan: LAN.into(),
        version: 2,
    };
    let new = Roles {
        wan: LAN.into(),
        lan: WAN.into(),
        version: 3,
    };
    let active = [port("vxlan0", WAN), port("vxwan0", LAN)];
    store(&file.with_file_name("ports.previous"), &old).unwrap();
    store(&file, &new).unwrap();
    store(&file.with_file_name("ports.trial"), &new).unwrap();
    assert!(guard_pending(&file, Some(&new)).is_err());
    assert!(guard_pending(&file, Some(&old)).is_ok());
    assert!(!complete_trial(&file, &[], &new, true).unwrap());
    assert!(complete_trial(&file, &active, &new, true).unwrap());
    assert!(guard_pending(&file, Some(&new)).is_ok());
    assert!(!complete_trial(&file, &active, &new, false).unwrap());
    store(&file.with_file_name("ports.trial"), &new).unwrap();
    assert!(complete_trial(&file, &active, &new, false).unwrap());
    assert_eq!(saved(&file).unwrap().unwrap(), Roles { version: 4, ..old });
}
