use super::*;
use serde::{Deserialize, Serialize};
use std::net::Ipv4Addr;
use std::path::Path as Disk;

#[derive(Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    version: u32,
    segments: Vec<Segment>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Segment {
    tag: u16,
    role: String,
    subnet: String,
    first: u8,
    last: u8,
}
impl Plan {
    pub fn render(&self, lan: &str, wan: Option<[Ipv4Addr; 2]>) -> Result<String> {
        let mut lines = String::new();
        let mut tags = std::collections::BTreeSet::from([15]);
        let mut networks = std::collections::BTreeSet::from([lan.to_string(), "10.15.0".into()]);
        if let Some([ip, _]) = wan {
            let [a, b, c, _] = ip.octets();
            networks.insert(format!("{a}.{b}.{c}"));
        }
        if self.segments.len() > 8 {
            return Err(Error::Invalid);
        }
        let mut uplink = false;
        for s in &self.segments {
            let prefix = s.subnet.strip_suffix(".0/24").ok_or(Error::Invalid)?;
            let addr = format!("{prefix}.0")
                .parse::<Ipv4Addr>()
                .map_err(|_| Error::Invalid)?;
            if addr.octets()[0] != 10
                || !networks.insert(prefix.to_string())
                || !tags.insert(s.tag)
                || !(1..4095).contains(&s.tag)
                || s.first < 2
                || s.last < s.first
                || s.last == 255
                || !matches!(s.role.as_str(), "wan" | "lan" | "bridge")
                || (s.role == "wan" && uplink)
            {
                return Err(Error::Invalid);
            }
            uplink |= s.role == "wan";
            lines.push_str(&format!(
                "{} {} {prefix} {} {}\n",
                s.tag, s.role, s.first, s.last
            ));
        }
        Ok(lines)
    }
}
fn read(path: &Disk) -> Result<Plan> {
    use std::io::Read;
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(target_os = "linux")]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = match options.open(path) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Plan::default()),
        Err(_) => return Err(Error::Internal),
        Ok(f) => f,
    };
    let meta = file.metadata().map_err(|_| Error::Internal)?;
    if !meta.is_file() || meta.len() > 4096 {
        return Err(Error::Invalid);
    }
    serde_json::from_reader(file.take(4097)).map_err(|_| Error::Invalid)
}
pub fn current(s: &Store) -> Result<Plan> {
    read(&s.proof.with_file_name("vlans.json"))
}
pub fn save(s: &Store, n: i64, mut plan: Plan) -> Result<()> {
    let file = s.proof.with_file_name("vlans.json");
    if plan.version != current(s)?.version {
        return Err(Error::Conflict);
    }
    plan.render(
        &controls::dhcp(s)?.3,
        controls::edge(&s.proof.with_file_name("dhcp.conf"))?.uplink,
    )?;
    plan.version = plan.version.checked_add(1).ok_or(Error::Conflict)?;
    snapshots::atomic(
        &file,
        &serde_json::to_vec(&plan).map_err(|_| Error::Invalid)?,
    )
    .map_err(|_| Error::Internal)?;
    shop::log(
        &s.db,
        n,
        "Owner",
        "Staged isolated tagged networks for next VM boot",
        None,
    )
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn staged() -> Result<String> {
    if !vm_disk::fixture() {
        return Err(Error::Invalid);
    }
    let root = Disk::new("/etc/verizonx/.verizonx-v2-lab");
    let (_, _, lan) = setup::activation().map_err(|_| Error::Invalid)?;
    read(&root.join("vlans.json"))?.render(&lan.3, controls::edge(&root.join("dhcp.conf"))?.uplink)
}
#[test]
fn networks_do_not_overlap() {
    let mut p = Plan::default();
    let segment = |tag, subnet: &str| Segment {
        tag,
        subnet: subnet.to_string(),
        first: 10,
        last: 32,
        role: "lan".into(),
    };
    p.segments.push(segment(20, "10.3.4.0/24"));
    assert_eq!(p.render("192.0.2", None).unwrap(), "20 lan 10.3.4 10 32\n");
    assert!(p.render("10.3.4", None).is_err());
    assert!(
        p.render("192.0.2", Some([Ipv4Addr::new(10, 3, 4, 1); 2]))
            .is_err()
    );
    for bad in [
        segment(15, "10.4.4.0/24"),
        segment(21, "10.15.0.0/24"),
        segment(20, "10.4.4.0/24"),
        segment(22, "10.3.4.0/24"),
        segment(23, "10.3.9 0.0/24"),
    ] {
        p.segments.push(bad);
        assert!(p.render("192.0.2", None).is_err());
        p.segments.pop();
    }
}
