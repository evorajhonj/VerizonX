use super::*;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, io::Read, path::Path as Disk};

#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    version: u32,
    pub enabled: bool,
    #[serde(default)]
    overhead: u8,
    #[serde(default)]
    atm: bool,
    #[serde(default)]
    rules: String,
}
impl Plan {
    fn render(&self) -> Result<String> {
        if self.overhead > 64 || self.rules.len() > 1024 {
            return Err(Error::Invalid);
        }
        let mut seen = BTreeSet::new();
        let mut text = String::from(
            "table inet vx_priority {\n chain traffic { type filter hook forward priority mangle; policy accept;\n",
        );
        for (incoming, outgoing, port) in
            [("vxlan0", "vxwan0", "dport"), ("vxwan0", "vxlan0", "sport")]
        {
            let path = format!("iifname \"{incoming}\" oifname \"{outgoing}\"");
            text += &format!(" {path} ip dscp set cs0\n");
            seen.clear();
            let mut endpoints = BTreeSet::new();
            let mut applications = String::new();
            for row in self.rules.lines().filter(|l| !l.trim().is_empty()) {
                let fields: Vec<_> = row.split_whitespace().collect();
                let [proto, num, tier] = fields.as_slice() else {
                    return Err(Error::Invalid);
                };
                let mark = match *tier {
                    "priority" => "cs5",
                    "video" => "af41",
                    "bulk" => "cs1",
                    "normal" => "cs0",
                    _ => return Err(Error::Invalid),
                };
                if *proto == "app" {
                    let (name, addr) = num.split_once('@').ok_or(Error::Invalid)?;
                    let ip = addr
                        .parse::<std::net::Ipv4Addr>()
                        .map_err(|_| Error::Invalid)?;
                    if name.is_empty()
                        || name.len() > 32
                        || !name
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
                        || ip.is_multicast()
                        || ip.is_unspecified()
                        || ip.is_loopback()
                        || ip.is_broadcast()
                        || !endpoints.insert(ip)
                        || endpoints.len() + seen.len() > 32
                    {
                        return Err(Error::Invalid);
                    }
                    let address = if port == "dport" { "daddr" } else { "saddr" };
                    applications +=
                        &format!(" {path} ip {address} {ip} counter ip dscp set {mark}\n");
                    continue;
                }
                let value = num.parse::<u16>().map_err(|_| Error::Invalid)?;
                if value == 0
                    || !matches!(*proto, "tcp" | "udp")
                    || !seen.insert((*proto, value))
                    || seen.len() + endpoints.len() > 32
                {
                    return Err(Error::Invalid);
                }
                text += &format!(" {path} {proto} {port} {value} ip dscp set {mark}\n");
            }
            text += &applications;
        }
        text += " }\n}\n";
        Ok(if self.enabled { text } else { String::new() })
    }
    #[cfg(any(test, feature = "net-lab"))]
    pub fn leaf(&self, kbps: u32) -> String {
        let framing = if self.atm { "atm" } else { "noatm" };
        format!(
            "bandwidth {kbps}kbit diffserv4 wash overhead {} {framing} memlimit 256kb",
            self.overhead
        )
    }
}
fn read(path: &Disk) -> Result<Plan> {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = match options.open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Plan::default()),
        _ => return Err(Error::Internal),
    };
    let meta = file.metadata().map_err(|_| Error::Internal)?;
    if !meta.is_file() || meta.len() > 8192 {
        return Err(Error::Invalid);
    }
    let plan: Plan = serde_json::from_reader(file.take(8193)).map_err(|_| Error::Invalid)?;
    plan.render()?;
    Ok(plan)
}
pub fn current(s: &Store) -> Result<Plan> {
    read(&s.proof.with_file_name("queues.json"))
}
pub async fn save(
    State(a): State<App>,
    h: HeaderMap,
    Json(mut plan): Json<Plan>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let version = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            if plan.version != current(s)?.version {
                return Err(Error::Conflict);
            }
            plan.render()?;
            plan.version = plan.version.checked_add(1).ok_or(Error::Invalid)?;
            snapshots::atomic(
                &s.proof.with_file_name("queues.json"),
                &serde_json::to_vec(&plan).map_err(|_| Error::Internal)?,
            )
            .map_err(|_| Error::Internal)?;
            shop::log(
                &s.db,
                n,
                "Owner",
                if plan.enabled {
                    "Staged CAKE priority profile"
                } else {
                    "Staged standard HTB profile"
                },
                None,
            )?;
            Ok(plan.version)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(json!({"version":version})))
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn staged() -> std::io::Result<Plan> {
    let home = Disk::new("/etc/verizonx/.verizonx-v2-lab");
    if !vm_disk::router() || home.is_symlink() {
        return Err(std::io::Error::other("VM only"));
    }
    read(&home.join("queues.json")).map_err(|_| std::io::Error::other("invalid queue profile"))
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn print_rules() -> std::io::Result<()> {
    print!(
        "{}",
        staged()?
            .render()
            .map_err(|_| std::io::Error::other("invalid queues"))?
    );
    Ok(())
}
#[test]
fn queue_profiles_are_typed_and_directional() {
    let mut p = Plan::default();
    assert!(p.render().unwrap().is_empty());
    p.enabled = true;
    p.rules = "udp 3074 priority\ntcp 443 normal".into();
    let text = p.render().unwrap();
    assert!(
        text.contains("udp dport 3074 ip dscp set cs5")
            && text.contains("udp sport 3074 ip dscp set cs5")
    );
    assert!(p.leaf(4000).contains("4000kbit diffserv4"));
    for invalid in [
        "app x@0.0.0.0 priority",
        "app x@192.0.2.1 video\napp y@192.0.2.1 normal",
        "app a;@192.0.2.1 priority",
        "tcp 0 video",
        "tcp 65536 normal",
        "tcp 22 other",
        "tcp 443 bulk\ntcp 443 video",
        "udp 80 bulk;",
    ] {
        p.rules = invalid.into();
        assert!(p.render().is_err());
    }
}

#[cfg(all(test, feature = "vm-router", target_os = "linux"))]
#[test]
fn disposable_guest_accepts_cake_and_priority_rules() {
    if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
        return;
    }
    assert!(vm_disk::fixture() && !Disk::new("/sys/class/net/eth0").exists());
    use std::process::Command;
    let p = Plan {
        enabled: true,
        overhead: 18,
        atm: false,
        rules: "udp 3074 priority\ntcp 80 normal\nudp 443 video\ntcp 20 bulk\napp match@192.0.2.77 priority".into(),
        version: 1,
    };
    let path = "/tmp/vx-suite-priority.nft";
    fs::write(path, p.render().unwrap()).unwrap();
    assert!(
        Command::new("nft")
            .args(["-c", "-f", path])
            .status()
            .unwrap()
            .success()
    );
    let tc = if Disk::new("/usr/sbin/tc").exists() {
        "/usr/sbin/tc"
    } else {
        "/sbin/tc"
    };
    assert!(
        Command::new(tc)
            .args([
                "qdisc", "add", "dev", "lo", "root", "handle", "1:", "htb", "default", "101"
            ])
            .status()
            .unwrap()
            .success()
    );
    assert!(
        Command::new(tc)
            .args([
                "class", "replace", "dev", "lo", "parent", "1:", "classid", "1:101", "htb", "rate",
                "4000kbit", "burst", "16kb"
            ])
            .status()
            .unwrap()
            .success()
    );
    let mut plan = p;
    let probe = || -> std::io::Result<()> {
        use std::net::UdpSocket;
        let socket = UdpSocket::bind("127.0.0.1:0")?;
        socket.set_read_timeout(Some(std::time::Duration::from_secs(3)))?;
        for n in 0..8u8 {
            socket.send_to(&[n; 512], socket.local_addr()?)?;
            let mut bytes = [0; 512];
            assert_eq!(socket.recv(&mut bytes)?, 512);
            assert_eq!(bytes, [n; 512]);
        }
        let stats = Command::new(tc)
            .args(["-s", "qdisc", "show", "dev", "lo"])
            .output()?;
        let text = String::from_utf8_lossy(&stats.stdout);
        let bytes = text
            .split("qdisc cake")
            .nth(1)
            .and_then(|v| v.split("qdisc ").next())
            .and_then(|v| v.split("Sent ").nth(1))
            .and_then(|v| v.split_whitespace().next())
            .and_then(|v| v.parse::<usize>().ok());
        assert!(
            stats.status.success() && bytes.is_some_and(|v| v >= 4096),
            "{text}"
        );
        Ok(())
    };
    for atm in [false, true] {
        plan.atm = atm;
        assert!(
            Command::new(tc)
                .args(["qdisc", "replace", "dev", "lo", "parent", "1:101", "cake"])
                .args(plan.leaf(4000).split_whitespace())
                .status()
                .unwrap()
                .success()
        );
        probe().unwrap();
    }
    assert!(
        Command::new(tc)
            .args(["qdisc", "del", "dev", "lo", "root"])
            .status()
            .unwrap()
            .success()
    );
}

#[cfg(all(test, feature = "vm-router", target_os = "linux"))]
#[test]
fn guest_endpoint_override_works_on_shared_ports() {
    if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
        return;
    }
    assert!(vm_disk::fixture() && !Disk::new("/sys/class/net/eth0").exists());
    use std::net::UdpSocket;
    use std::process::Command;
    let listener = UdpSocket::bind("127.0.0.77:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let other = UdpSocket::bind(("127.0.0.78", port)).unwrap();
    let profile = Plan {
        enabled: true,
        rules: format!("app call@192.0.2.77 priority\nudp {port} bulk"),
        ..Default::default()
    };
    let text = profile.render().unwrap();
    assert!(text.contains("ip saddr 192.0.2.77 counter ip dscp set cs5"));
    let mut lines = String::new();
    for row in text.lines().filter(|s| s.contains("iifname \"vxlan0\"")) {
        lines += &row
            .replace("iifname \"vxlan0\" oifname \"vxwan0\"", "oifname \"lo\"")
            .replace("192.0.2.77", "127.0.0.77");
        lines.push('\n');
    }
    let path = "/tmp/vx-app-test.nft";
    fs::write(path,format!("table inet vx_app_test {{\n chain check {{ type filter hook output priority mangle; policy accept;\n{lines} udp dport {port} ip dscp cs5 counter\n udp dport {port} ip dscp cs1 counter\n }}\n}}\n")).unwrap();
    let nft = |args: &[&str]| Command::new("nft").args(args).output().unwrap();
    let result = nft(&["-f", path]);
    assert!(result.status.success(), "{result:?}");
    let tx = UdpSocket::bind("127.0.0.1:0").unwrap();
    for dest in [&listener, &other] {
        tx.send_to(b"fixture", dest.local_addr().unwrap()).unwrap();
    }
    let counters = nft(&["list", "table", "inet", "vx_app_test"]);
    let _ = nft(&["delete", "table", "inet", "vx_app_test"]);
    let out = String::from_utf8_lossy(&counters.stdout);
    assert_eq!(out.matches("counter packets 1 ").count(), 3, "{out}");
}
