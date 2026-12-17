//! Owner rules are parsed, never interpreted as fragments of a system configuration.
use super::*;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeSet, io::Read, net::Ipv4Addr, path::Path as Disk};

#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Rules {
    version: u32,
    hosts: String,
    blocked: String,
    free: String,
    reservations: String,
    #[serde(default)]
    resolvers: String,
}

fn host(s: &str) -> bool {
    s.len() <= 200
        && s.contains('.')
        && !s.ends_with(".vx.test")
        && s != "vx.test"
        && !s.ends_with(".local")
        && s.split('.').all(|p| {
            !p.is_empty()
                && p.len() <= 63
                && !p.starts_with('-')
                && !p.ends_with('-')
                && p.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
        && s.rsplit('.')
            .next()
            .is_some_and(|end| end.bytes().all(|b| b.is_ascii_lowercase()))
}
fn addr(s: &str) -> Result<Ipv4Addr> {
    let ip: Ipv4Addr = s.parse().map_err(|_| Error::Invalid)?;
    let [a, b, _, d] = ip.octets();
    if a == 0
        || a >= 224
        || a == 127
        || d == 0
        || d == 255
        || ip.is_link_local()
        || (a == 10 && b == 15)
    {
        return Err(Error::Invalid);
    }
    Ok(ip)
}
fn lines(s: &str) -> Result<Vec<Vec<&str>>> {
    if !s.is_ascii() || s.len() > 2048 || s.lines().count() > 32 {
        return Err(Error::Invalid);
    }
    Ok(s.lines()
        .map(|l| l.split_ascii_whitespace().collect::<Vec<_>>())
        .filter(|l| !l.is_empty())
        .collect())
}
impl Rules {
    fn compile(&self, lan: &controls::Lan) -> Result<(String, String)> {
        let mut dns = String::new();
        let mut nft = String::new();
        let mut names = BTreeSet::new();
        let mut blocked = BTreeSet::new();
        for row in lines(&self.blocked)? {
            let [v] = row.as_slice() else {
                return Err(Error::Invalid);
            };
            if host(v) {
                if !names.insert(*v) {
                    return Err(Error::Invalid);
                }
                dns.push_str(&format!("address=/{v}/\n"));
            } else {
                let ip = addr(v)?;
                if !blocked.insert(ip) {
                    return Err(Error::Invalid);
                }
                nft.push_str(&format!("insert rule inet vx_lab forward iifname \"vxlan0\" ip daddr {ip} drop\ninsert rule inet vx_lab forward iifname \"vxwan0\" ip saddr {ip} drop\n"));
            }
        }
        for row in lines(&self.hosts)? {
            let [name, v] = row.as_slice() else {
                return Err(Error::Invalid);
            };
            let ip = addr(v)?;
            if !host(name)
                || blocked.contains(&ip)
                || names.iter().any(|n| {
                    name.ends_with(&format!(".{n}"))
                        && self.blocked.lines().any(|line| line.trim() == *n)
                })
                || !names.insert(*name)
            {
                return Err(Error::Invalid);
            }
            dns.push_str(&format!("local=/{name}/\nhost-record={name},{ip}\n"));
        }
        let mut servers = BTreeSet::new();
        for row in lines(&self.resolvers)? {
            let [value] = row.as_slice() else {
                return Err(Error::Invalid);
            };
            let ip = addr(value)?;
            if ip.to_string().starts_with(&format!("{}.", lan.3))
                || blocked.contains(&ip)
                || !servers.insert(ip)
                || servers.len() > 3
            {
                return Err(Error::Invalid);
            }
            dns.push_str(&format!("server={ip}\n"));
        }
        let mut endpoints = BTreeSet::new();
        for row in lines(&self.free)? {
            let [v, proto, p] = row.as_slice() else {
                return Err(Error::Invalid);
            };
            let ip = addr(v)?;
            let port: u16 = p.parse().map_err(|_| Error::Invalid)?;
            if ip.is_private()
                || ip.to_string().starts_with(&(lan.3.clone() + "."))
                || blocked.contains(&ip)
                || !matches!(*proto, "tcp" | "udp")
                || matches!(port, 0 | 53 | 67 | 68 | 8788)
                || !endpoints.insert((ip, *proto, port))
            {
                return Err(Error::Invalid);
            }
            if *proto == "tcp" && port == 80 {
                nft.push_str(&format!("insert rule inet vx_lab captive iifname \"vxlan0\" ip daddr {ip} tcp dport 80 return\n"));
            }
            nft.push_str(&format!("insert rule inet vx_lab forward iifname \"vxlan0\" oifname \"vxwan0\" ip saddr {}.0/24 ip daddr {ip} {proto} dport {port} accept\ninsert rule inet vx_lab forward iifname \"vxwan0\" oifname \"vxlan0\" ip saddr {ip} {proto} sport {port} ct state established accept\n",lan.3));
        }
        let mut macs = BTreeSet::new();
        let mut hosts = BTreeSet::new();
        for row in lines(&self.reservations)? {
            let [mac, num] = row.as_slice() else {
                return Err(Error::Invalid);
            };
            let mac = mac.to_ascii_lowercase();
            let id: u8 = num.parse().map_err(|_| Error::Invalid)?;
            if !setup::valid(&mac)
                || matches!(mac.as_str(), "02:00:00:00:00:02" | "02:00:00:00:00:03")
                || id < lan.0.saturating_add(2)
                || id >= lan.0.saturating_add(lan.2)
                || !hosts.insert(id)
                || !macs.insert(mac.clone())
            {
                return Err(Error::Invalid);
            }
            dns.push_str(&format!("dhcp-host={mac},{}.{id}\n", lan.3));
            nft.push_str(&format!("insert rule inet vx_lab verify_lan iifname \"vxlan0\" ip saddr {}.{id} ether saddr != {mac} drop\n",lan.3));
        }
        Ok((dns, nft))
    }
}
fn read(path: &Disk) -> Result<Rules> {
    let f = match fs::File::open(path) {
        Ok(f) => f,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Rules::default()),
        Err(_) => return Err(Error::Internal),
    };
    let mut data = Vec::new();
    f.take(32769)
        .read_to_end(&mut data)
        .map_err(|_| Error::Internal)?;
    if data.len() > 32768 {
        return Err(Error::Invalid);
    }
    serde_json::from_slice(&data).map_err(|_| Error::Invalid)
}
pub fn current(s: &Store) -> Result<Rules> {
    read(&s.proof.with_file_name("access.json"))
}
pub fn validate(s: &Store, lan: &controls::Lan) -> Result<()> {
    current(s)?.compile(lan).map(|_| ())
}
pub async fn save(
    State(a): State<App>,
    h: HeaderMap,
    Json(mut rules): Json<Rules>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let version = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            if current(s)?.version != rules.version {
                return Err(Error::Conflict);
            }
            rules.compile(&controls::dhcp(s)?)?;
            rules.version = rules.version.checked_add(1).ok_or(Error::Invalid)?;
            let bytes = serde_json::to_vec(&rules).map_err(|_| Error::Internal)?;
            if bytes.len() > 32768 {
                return Err(Error::Invalid);
            }
            snapshots::atomic(&s.proof.with_file_name("access.json"), &bytes)
                .map_err(|_| Error::Internal)?;
            shop::log(
                &s.db,
                n,
                "Owner",
                "Staged DNS, DHCP and access rules for next VM boot",
                None,
            )?;
            Ok(rules.version)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(json!({"version":version})))
}
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub fn render(dns: bool) -> std::result::Result<(), Box<dyn std::error::Error>> {
    use std::os::unix::fs::OpenOptionsExt;
    if !vm_disk::router() {
        return Err("VM only".into());
    }
    let (_, _, lan) = setup::activation()?;
    let home = Disk::new("/etc/verizonx/.verizonx-v2-lab");
    let path = home.join("access.json");
    if !path.try_exists()? {
        return Ok(());
    }
    if fs::symlink_metadata(home)?.is_symlink() {
        return Err("invalid directory".into());
    }
    let f = fs::OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    if !f.metadata()?.is_file() || f.metadata()?.len() > 32768 {
        return Err("invalid access profile".into());
    }
    let rules: Rules = serde_json::from_reader(f.take(32769))?;
    let (d, n) = rules.compile(&lan).map_err(|_| "invalid access profile")?;
    print!("{}", if dns { d } else { n });
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn resolvers_are_scoped_and_bounded() {
        let lan = controls::parse_dhcp("20 15 48 10.44.0 vlan").unwrap();
        let mut rules = Rules {
            resolvers: "198.51.100.2\n198.51.100.3".into(),
            blocked: "198.51.100.4".into(),
            ..Default::default()
        };
        assert_eq!(
            rules.compile(&lan).unwrap().0,
            "server=198.51.100.2\nserver=198.51.100.3\n"
        );
        for invalid in [
            "10.44.0.2",
            "127.0.0.1",
            "198.51.100.4",
            "198.51.100.2\n198.51.100.2",
            "a.test",
            "198.51.100.2\n198.51.100.3\n198.51.100.5\n198.51.100.6",
        ] {
            rules.resolvers = invalid.into();
            assert!(rules.compile(&lan).is_err());
        }
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    #[test]
    fn disconnected_guest_dns_and_prelogin_rules() {
        if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
            return;
        }
        assert!(crate::vm_disk::fixture() && !Disk::new("/sys/class/net/eth0").exists());
        let lan = controls::parse_dhcp("20 15 48 10.44.0 vlan").unwrap();
        let rules = Rules {
            resolvers: "198.51.100.2".into(),
            blocked: "ads.test\n198.51.100.3".into(),
            free: "198.51.100.2 udp 42070\n198.51.100.2 tcp 80".into(),
            reservations: "02:00:00:00:00:04 24".into(),
            ..Default::default()
        };
        let (dns, nft) = rules.compile(&lan).unwrap();
        let run = |name: &str, args: &[&str]| {
            assert!(
                std::process::Command::new(name)
                    .args(args)
                    .status()
                    .unwrap()
                    .success()
            )
        };
        std::fs::write(
            "/tmp/vx-dns-check",
            format!("no-resolv\ndhcp-range=10.44.0.20,10.44.0.67,255.255.255.0,15m\n{dns}"),
        )
        .unwrap();
        run("/usr/sbin/dnsmasq", &["--test", "-C", "/tmp/vx-dns-check"]);
        // Validate the unmodified rule expressions before binding a copy to
        // loopback. Only the three synthetic destination addresses are local.
        let original = nft.replace("inet vx_lab ", "inet vx_access_test ");
        std::fs::write("/tmp/vx-rule-check",format!("table inet vx_access_test {{\nchain forward {{ }}\nchain verify_lan {{ }}\nchain captive {{ }}\n}}\n{original}")).unwrap();
        run("nft", &["-c", "-f", "/tmp/vx-rule-check"]);
        let aliases = ["10.44.0.20/32", "198.51.100.2/32", "198.51.100.3/32"];
        for ip in aliases {
            run("ip", &["addr", "add", ip, "dev", "lo"]);
        }
        let mut table = String::from(
            "table inet vx_access_test {\nchain forward { type filter hook output priority 0; policy accept;\nip saddr 10.44.0.20 ip daddr 198.51.100.2 drop\n}\n}\n",
        );
        for line in original
            .lines()
            .filter(|l| l.contains("forward iifname \"vxlan0\""))
        {
            table += &line
                .replace("iifname \"vxlan0\" ", "")
                .replace("oifname \"vxwan0\" ", "");
            table.push('\n');
        }
        std::fs::write("/tmp/vx-rule-check", table).unwrap();
        run("nft", &["-f", "/tmp/vx-rule-check"]);
        use std::net::UdpSocket;
        let src = UdpSocket::bind("10.44.0.20:0").unwrap();
        for (addr, allowed) in [
            ("198.51.100.2:42070", true),
            ("198.51.100.2:42071", false),
            ("198.51.100.3:42070", false),
        ] {
            let dst = UdpSocket::bind(addr).unwrap();
            dst.set_read_timeout(Some(std::time::Duration::from_millis(400)))
                .unwrap();
            let sent = src.send_to(b"fixture", addr);
            if allowed {
                assert_eq!(sent.unwrap(), 7);
            }
            let mut bytes = [0; 7];
            assert_eq!(dst.recv(&mut bytes).is_ok(), allowed);
            if allowed {
                assert_eq!(&bytes, b"fixture");
            }
        }
        run("nft", &["delete", "table", "inet", "vx_access_test"]);
        for ip in aliases {
            run("ip", &["addr", "del", ip, "dev", "lo"]);
        }
    }
    #[test]
    fn rule_isolation() {
        let lan = controls::parse_dhcp("20 15 48 10.44.0 vlan").unwrap();
        let r = Rules {
            hosts: "offers.test 198.51.100.2".into(),
            blocked: "ads.test\n198.51.100.3".into(),
            reservations: "02:00:00:00:00:04 24".into(),
            free: "198.51.100.2 tcp 80".into(),
            ..Default::default()
        };
        let (d, n) = r.compile(&lan).unwrap();
        assert!(
            n.contains("10.44.0.24 ether saddr")
                && n.contains("tcp dport 80 return")
                && d.contains("local=/offers.test/\nhost-record=offers.test,198.51.100.2")
        );
        for bad in [
            "198.51.100.3 tcp 80",
            "198.51.100.2 tcp 8788",
            "127.0.0.1 tcp 80",
            "10.44.0.3 tcp 80",
            "198.51.100.2 tcp 80;",
            "198.51.100.2 all 1",
        ] {
            assert!(
                Rules {
                    free: bad.into(),
                    ..r.clone()
                }
                .compile(&lan)
                .is_err()
            );
        }
        for bad in [
            "portal.vx.test 198.51.100.2",
            "a.ads.test 198.51.100.2",
            "a,test 198.51.100.2",
            "x.test 1.2.3.4\nserver=/#/x",
        ] {
            assert!(
                Rules {
                    hosts: bad.into(),
                    ..r.clone()
                }
                .compile(&lan)
                .is_err()
            );
        }
        assert!(r.compile(&controls::defaults()).is_err());
    }
}
