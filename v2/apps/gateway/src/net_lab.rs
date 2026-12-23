//! Bounded address pool for isolated router fixtures.
use super::*;
use axum::extract::ConnectInfo;
use network::prefix;
use std::{
    io::Write,
    net::SocketAddr,
    process::{Command, Stdio},
};

pub(crate) fn portal_ip() -> String {
    let octet = std::env::var("VX_PORTAL")
        .ok()
        .and_then(|s| s.parse::<u8>().ok())
        .filter(|x| (1..=254).contains(x))
        .unwrap_or(1);
    format!("{}.{octet}", prefix())
}
fn count() -> usize {
    std::env::var("VX_POOL")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .filter(|n| (2..=128).contains(n) && usize::from(first()) + n <= 255)
        .unwrap_or(2)
}
fn first() -> u8 {
    static FIRST: std::sync::OnceLock<u8> = std::sync::OnceLock::new();
    *FIRST.get_or_init(|| {
        std::env::var("VX_FIRST")
            .ok()
            .and_then(|s| s.parse().ok())
            .filter(|v| (2..=253).contains(v))
            .unwrap_or(2)
    })
}

pub(crate) fn portal_peer(ip: std::net::IpAddr) -> bool {
    let std::net::IpAddr::V4(addr) = ip else { return false };
    let last = addr.octets()[3];
    (first()..first()+count() as u8).contains(&last) && addr.to_string()==format!("{}.{last}",prefix())
}

async fn only_lan(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    request: Request,
    next: Next,
) -> Response {
    if !portal_peer(peer.ip())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    #[cfg(feature="appliance")]
    let shared = crate::vm_disk::appliance();
    #[cfg(not(feature="appliance"))]
    let shared = false;
    let ip = portal_ip();
    if request
        .headers()
        .get(header::HOST)
        .is_none_or(|v| v != format!("{}:8080", portal_ip()).as_str() && v != "portal.vx.test:8080" && !(shared && (v==ip.as_str() || v=="portal.vx.test")))
    {
        return if request.method() == Method::GET {
            Redirect::temporary(&if shared {format!("http://{ip}/")} else {format!("http://{ip}:8080/")}).into_response()
        } else {
            StatusCode::FORBIDDEN.into_response()
        };
    }
    if shared && request.method()==Method::GET {
        let mut response = match request.uri().path() {
            "/admin" | "/admin/" => Some(Html(include_str!("../../../ui/customer/mobile-admin.html")
                .replace("{{IP}}", &ip)).into_response()),
            "/admin/verizonx.crt" => Some(match fs::read("/etc/verizonx/mobile-ca.crt") {
                Ok(der) => ([(header::CONTENT_TYPE,"application/x-x509-ca-cert"),
                    (header::CONTENT_DISPOSITION,"attachment; filename=VerizonX.crt")],der).into_response(),
                Err(_) => StatusCode::SERVICE_UNAVAILABLE.into_response(),
            }),
            _ => None,
        };
        if let Some(mut page) = response.take() {
            page.headers_mut().insert(header::CACHE_CONTROL,"no-store".parse().unwrap());
            page.headers_mut().insert(header::CONTENT_SECURITY_POLICY,"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'".parse().unwrap());
            return page;
        }
    }
    if request.headers().get(header::ORIGIN).is_some_and(|v| {
        v != format!(
            "http://{}",
            request.headers()[header::HOST].to_str().unwrap_or("")
        )
        .as_str()
    }) || (request.method() == Method::POST
        && request.headers().get("x-vx2").is_none_or(|v| v != "local"))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(request).await;
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    response
}

fn bind_verified(
    s: &mut Store,
    id: String,
    addr: std::net::Ipv4Addr,
    leases: &Devices,
    n: i64,
    command: bool,
) -> Result<()> {
    use rusqlite::OptionalExtension;
    let ip = addr.octets()[3];
    let mac = leases.get(&ip).ok_or(Error::WaitingDhcp)?;
    let paid =
        s.db.query_row(
            "SELECT remaining>0 FROM customers WHERE id=?1",
            [&id],
            |r| r.get::<_, bool>(0),
        )
        .optional()?
        .ok_or(Error::Unauthorized)?;
    // A captive browser can leave an empty binding when the phone opens its regular browser.
    // Never move an active pass, a coin reservation, stored coins or attempt limits.
    for (&other, owner) in &s.network.bindings {
        if (other == ip) == (owner == &id)
            || !leases.get(&other).is_some_and(|v| s.network.identities.get(&other) == Some(v))
        {
            continue;
        }
        if other != ip {
            return Err(Error::ActiveBrowser);
        }
        customers::allowed(&s.db, owner)?;
        let protected: bool = s.db.query_row(
            "SELECT EXISTS(SELECT 1 FROM customers WHERE id=?1 AND remaining>0)
             OR EXISTS(SELECT 1 FROM leases WHERE customer=?1 AND (closed IS NULL OR
                 (outcome='empty' AND closed>?2-(SELECT max(window_s,cooldown)*1000 FROM temp.slot_config))))
             OR EXISTS(SELECT 1 FROM batches WHERE customer=?1 AND spent_on IS NULL
                 AND event NOT IN (SELECT event FROM deposit_voids))",
            rusqlite::params![owner, n], |r| r.get(0),
        )?;
        if protected {
            return Err(Error::ActiveBrowser);
        }
    }
    customers::observe(&mut s.db, &id, &addr.to_string(), mac, n)?;
    if command || paid {
        s.network.bindings.retain(|_, owner| owner != &id);
        s.network.identities.insert(ip, mac.clone());
        s.network.bindings.insert(ip, id);
    }
    Ok(())
}

#[test]
fn real_phones_can_reserve_from_first_pool_addresses() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("data")).unwrap();
    let mut s = app.store.lock().unwrap();
    let (leases, _) = parse_devices(
        "200 aa:bb:cc:dd:ee:01 10.0.0.20 phone *\n200 de:ad:be:ef:00:22 10.0.0.21 tablet *",
        100, "10.0.0", 20, 8);
    assert_eq!(leases.len(), 2);
    let addr = [10,0,0,20].into();
    s.db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('old',0),('phone',0);").unwrap();
    assert_eq!(bind_verified(&mut s, "phone".into(), addr, &Devices::new(), 1, true), Err(Error::WaitingDhcp));
    bind_verified(&mut s, "old".into(), addr, &leases, 2, true).unwrap();
    bind_verified(&mut s, "phone".into(), addr, &leases, 3, true).unwrap();
    assert_eq!(s.network.bindings[&20], "phone");
    network::set_hold(&mut s.db, false, 4).unwrap();
    let cmd = serde_json::from_value(json!({"request":"0123456789abcdef0123456789abcdef","action":"reserve"})).unwrap();
    let receipt = ledger::apply(&mut s.db, "phone", cmd, 5).unwrap();
    assert!(receipt["lease"].is_string());
    assert_eq!(bind_verified(&mut s, "old".into(), addr, &leases, 6, true), Err(Error::ActiveBrowser));
    s.db.execute("UPDATE leases SET closed=7,outcome='empty'", []).unwrap();
    assert_eq!(bind_verified(&mut s, "old".into(), addr, &leases, 8, true), Err(Error::ActiveBrowser));
    s.db.execute_batch("UPDATE leases SET outcome='saved';
        INSERT INTO batches(event,lease,customer,station,pulses,cents,seconds,created,source)
        SELECT 'deposit',id,customer,station,1,100,900,6,'serial' FROM leases;").unwrap();
    assert_eq!(bind_verified(&mut s, "old".into(), addr, &leases, 9, true), Err(Error::ActiveBrowser));
    assert_eq!(s.network.bindings[&20], "phone");
}

#[test]
fn randomized_address_requires_continuity() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("data")).unwrap();
    let mut s = app.store.lock().unwrap();
    s.db.execute_batch(
        "INSERT INTO customers(id,checkpoint,remaining) VALUES('owner',0,120000),('new',0,0);",
    )
    .unwrap();
    let mut leases = Devices::from([
        (4, "02:00:00:00:00:04".into()),
        (5, "02:00:00:00:00:05".into()),
    ]);
    let a = [192, 0, 2, 4].into();
    let b = [192, 0, 2, 5].into();
    bind_verified(&mut s, "owner".into(), a, &leases, 1, true).unwrap();
    assert_eq!(
        bind_verified(&mut s, "new".into(), a, &leases, 2, true),
        Err(Error::ActiveBrowser)
    );
    assert_eq!(
        bind_verified(&mut s, "owner".into(), b, &leases, 3, false),
        Err(Error::ActiveBrowser)
    );
    assert_eq!(
        bind_verified(&mut s, "unknown".into(), b, &leases, 3, false),
        Err(Error::Unauthorized)
    );
    leases.remove(&4);
    bind_verified(&mut s, "owner".into(), b, &leases, 4, false).unwrap();
    assert_eq!(s.network.bindings.len(), 1);
    assert_eq!(s.network.bindings[&5], "owner");
    assert_eq!(
        s.db.query_row(
            "SELECT mac FROM device_links WHERE customer='owner'",
            [],
            |r| r.get::<_, String>(0)
        )
        .unwrap(),
        leases[&5]
    );
    assert_eq!(
        s.db.query_row("SELECT remaining FROM customers WHERE id='new'", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap(),
        0
    );
}

async fn linked_customer(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    State(a): State<App>,
    h: HeaderMap,
) -> Result<Json<Value>> {
    let id = auth::identity(&h, DEVICE)?;
    let std::net::IpAddr::V4(addr) = peer.ip() else {
        return Err(Error::Unauthorized);
    };
    let mac = a
        .run(move |s, n| {
            let leases = clients();
            bind_verified(s, id, addr, &leases, n, false)?;
            leases
                .get(&addr.octets()[3])
                .cloned()
                .ok_or(Error::Conflict)
        })
        .await?;
    let Json(mut view) = customer(State(a), h).await?;
    view["ip"] = json!(addr);
    view["mac"] = json!(mac);
    Ok(Json(view))
}

async fn bind_customer(
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    State(a): State<App>,
    h: HeaderMap,
    Json(cmd): Json<ledger::Command>,
) -> Result<Response> {
    let std::net::IpAddr::V4(addr) = peer.ip() else {
        return Err(Error::Unauthorized);
    };
    customer_command(a, h, cmd, move |s, id, n| {
        bind_verified(s, id.to_owned(), addr, &clients(), n, true)
    })
        .await
        .map(IntoResponse::into_response)
}

fn apply(ttl: [i64; 128]) -> std::io::Result<()> {
    let mut p = Command::new(if std::path::Path::new("/usr/sbin/nft").exists() {
        "/usr/sbin/nft"
    } else {
        "/sbin/nft"
    })
    .args(["-f", "-"])
    .stdin(Stdio::piped())
    .spawn()?;
    let mut input = p.stdin.take().unwrap();
    let mut policy = String::from("flush set inet vx_lab paid\n");
    for (k, ms) in ttl.into_iter().take(count()).enumerate() {
        if ms > 0 {
            policy += &format!(
                "add element inet vx_lab paid {{ {}.{} timeout {}ms }}\n",
                prefix(),
                k + usize::from(first()),
                ms.min(3000)
            );
        }
    }
    let write = input.write_all(policy.as_bytes());
    drop(input);
    let status = p.wait()?;
    write?;
    if !status.success() {
        return Err(std::io::Error::other("net-lab policy rejected"));
    }
    Ok(())
}

pub async fn start(app: App) -> std::io::Result<()> {
    let mapping = fs::read_to_string("/proc/self/uid_map")?;
    let ids: Vec<_> = mapping.split_whitespace().collect();
    if !matches!(ids.as_slice(),["0",parent,"1"] if *parent!="0")
        || ["user", "net"].iter().any(|kind| {
            let Ok(before) = std::env::var(format!("VX_BEFORE_{kind}")) else {
                return true;
            };
            fs::read_link(format!("/proc/self/ns/{kind}"))
                .map_or(true, |current| current == std::path::Path::new(&before))
        })
        || !fs::read_to_string("/proc/net/dev")?.contains("vxlan0:")
        || !fs::read_to_string("/proc/net/dev")?.contains("vxwan0:")
    {
        return Err(std::io::Error::other(
            "net-lab requires disposable user and network namespaces",
        ));
    }

    apply([0; 128])?;
    shape([(4000, 1000); 128], true)?;
    launch(app, false).await
}
async fn launch(app: App, vm: bool) -> std::io::Result<()> {
    serve_portal(app.clone()).await?;
    tokio::spawn(supervise(app, vm));
    Ok(())
}

// Radio fixture has no forwarding plane. Never start privileged route control here.
#[cfg(target_os = "linux")]
pub async fn radio_fixture(app: App) -> std::io::Result<()> {
    let names = fs::read_dir("/sys/class/net")?
        .map(|e| e.map(|x| x.file_name()))
        .collect::<std::io::Result<Vec<_>>>()?;
    if names.iter().any(|n| {
        !["lo", "wlan0", "wlan2", "hwsim0"]
            .iter()
            .any(|expected| n == expected)
    }) || !fs::read_to_string("/proc/cmdline")?
        .split_whitespace()
        .any(|s| s == "vx_hwsim=1")
        || fs::read_to_string("/proc/sys/net/ipv4/ip_forward")?.trim() != "0"
        || !["wlan0", "wlan2"].iter().all(|iface| {
            fs::canonicalize(format!("/sys/class/net/{iface}/phy80211"))
                .is_ok_and(|p| p.to_string_lossy().contains("mac80211_hwsim"))
        })
    {
        return Err(std::io::Error::other("requires isolated simulated radios"));
    }
    serve_portal(app).await
}

async fn serve_portal(app: App) -> std::io::Result<()> {
    let listener = tokio::net::TcpListener::bind(format!("{}:8080", portal_ip())).await?;
    app.run(|s, n| {
        s.network.lab = true;
        network::set_hold(&mut s.db, true, n)?;
        Ok(())
    })
    .await
    .map_err(|_| std::io::Error::other("initial protection failed"))?;
    let lan = Router::new()
        .route(
            "/",
            get(|| async { Html(include_str!("../../../ui/customer/index.html")) }),
        )
        .route(
            "/admin/{file}",
            get(|Path(file): Path<String>| async move {
                match file.as_str() {
                    "VerizonX.svg" | "Inter-Bold.woff2" | "Inter-Medium.woff2" => asset(&file),
                    _ => StatusCode::NOT_FOUND.into_response(),
                }
            }),
        )
        .route("/api/v2/customer", get(linked_customer).post(identify))
        .route("/api/v2/command", post(bind_customer))
        .fallback(|| async { StatusCode::NOT_FOUND })
        .layer(DefaultBodyLimit::max(4096))
        .layer(middleware::from_fn(only_lan))
        .with_state(app.clone());
    tokio::spawn(async move {
        if axum::serve(
            listener,
            lan.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .await
        .is_err()
        {
            eprintln!("Test LAN listener stopped");
        }
    });
    Ok(())
}
type Rates = [(u32, u32); 128];
fn shape(rates: Rates, init: bool) -> std::io::Result<()> {
    shape_plan(rates, init, &queues::Plan::default())
}
fn shape_plan(rates: Rates, init: bool, plan: &queues::Plan) -> std::io::Result<()> {
    let batch = shape_batch(rates, init, plan)?;
    run_batch(&batch)
}
fn shape_batch(rates: Rates, init: bool, plan: &queues::Plan) -> std::io::Result<String> {
    let mut batch = String::new();
    let mut tc = |args: &[&str]| -> std::io::Result<()> {
        batch.push_str(&args.join(" "));
        batch.push('\n');
        Ok(())
    };
    let mut shaped = vec![("vxlan0", "dst"), ("vxwan0", "src")];
    if std::path::Path::new("/sys/class/net/vxwan1").exists() {
        shaped.push(("vxwan1", "src"));
    }
    for (device, field) in shaped {
        if init {
            tc(&[
                "qdisc", "add", "dev", device, "root", "handle", "1:", "htb", "default", "99",
            ])?;
        }
        for (n, (down, up)) in rates.into_iter().take(count()).enumerate() {
            let host = n + usize::from(first());
            let class = format!("1:{:x}", host + 256);
            let kbps = if field == "dst" { down } else { up };
            tc(&[
                "class",
                "replace",
                "dev",
                device,
                "parent",
                "1:",
                "classid",
                &class,
                "htb",
                "rate",
                &format!("{kbps}kbit"),
                "burst",
                "16kb",
            ])?;
            if plan.enabled {
                tc(&[
                    "qdisc",
                    "replace",
                    "dev",
                    device,
                    "parent",
                    &class,
                    "cake",
                    &plan.leaf(kbps),
                ])?;
            }
            if init {
                tc(&[
                    "filter",
                    "add",
                    "dev",
                    device,
                    "protocol",
                    "ip",
                    "parent",
                    "1:",
                    "prio",
                    "1",
                    "u32",
                    "match",
                    "ip",
                    field,
                    &format!("{}.{host}/32", prefix()),
                    "flowid",
                    &class,
                ])?;
            }
        }
    }
    Ok(batch)
}
fn run_batch(batch: &str) -> std::io::Result<()> {
    let mut child = Command::new(if std::path::Path::new("/usr/sbin/tc").exists() {
        "/usr/sbin/tc"
    } else {
        "/sbin/tc"
    })
    .args(["-batch", "-"])
    .stdin(Stdio::piped())
    .spawn()?;
    let sent = child.stdin.take().unwrap().write_all(batch.as_bytes());
    let result = child.wait()?;
    sent?;
    if !result.success() {
        return Err(std::io::Error::other("traffic control batch failed"));
    }
    Ok(())
}
type Devices = std::collections::BTreeMap<u8, String>;
fn clients() -> Devices {
    lease_data().0
}
fn lease_data() -> (Devices, Devices) {
    let Some(root) = std::env::var_os("VX_DATA_HOME") else {
        return Default::default();
    };
    let Ok(text) = fs::read_to_string(if cfg!(feature = "appliance") || std::env::var_os("VX_VM").is_some() {
        PathBuf::from("/tmp/vx-dhcp.leases")
    } else {
        PathBuf::from(root).join("leases")
    }) else {
        return Default::default();
    };
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    parse_devices(&text, now, prefix(), first(), count())
}
fn parse_devices(
    text: &str,
    now: u64,
    prefix: &str,
    start: u8,
    limit: usize,
) -> (Devices, Devices) {
    let mut names = Devices::new();
    let mut devices = Devices::new();
    for line in text.lines() {
        let entry = (|| {
            let mut fields = line.split_whitespace();
            let expiry = fields.next()?.parse::<u64>().ok()?;
            let mac = fields.next()?;
            let ip = fields
                .next()?
                .strip_prefix(&format!("{prefix}."))?
                .parse::<u8>()
                .ok()?;
            if expiry <= now
                || ip < start
                || usize::from(ip - start) >= limit
                || mac.len() != 17
                || !mac.bytes().enumerate().all(|(i, c)| {
                    if i % 3 == 2 {
                        c == 58
                    } else {
                        c.is_ascii_hexdigit()
                    }
                })
            {
                return None;
            }
            let label = fields.next().filter(|v| {
                v.len() <= 63
                    && v.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
            });
            Some((ip, mac.to_owned(), label))
        })();
        if let Some((ip, mac, label)) = entry {
            devices.insert(ip, mac);
            names.remove(&ip);
            if let Some(label) = label {
                names.insert(ip, label.to_string());
            }
        }
    }
    (devices, names)
}
async fn reachable(addr: &str) -> bool {
    matches!(
        tokio::time::timeout(
            Duration::from_millis(if cfg!(feature = "appliance") { 1500 } else { 400 }),
            tokio::net::TcpStream::connect(addr)
        )
        .await,
        Ok(Ok(_))
    )
}
async fn supervise(app: App, _vm: bool) {
    let mut changes = app.updates.subscribe();
    let limit = std::env::var("VX_SESSIONS")
        .ok()
        .and_then(|s| s.parse::<usize>().ok())
        .filter(|v| (1..=count()).contains(v))
        .unwrap_or_else(count);
    let mut admitted = std::collections::BTreeSet::new();
    let mut current = None;
    let mut watch = presence::Watch::default();
    let mut previous: Vec<Option<(String, i64)>> = vec![None; count()];
    let mut healthy = 0_u8;
    let mut last_probe = Instant::now() - Duration::from_secs(1);
    let mut wan = false;
    let mut dns = false;
    loop {
        if last_probe.elapsed() >= Duration::from_millis(if cfg!(feature = "appliance") && healthy >= 2 { 5000 } else { 500 }) {
            let dns_addr = format!("{}:53", portal_ip());
            let physical = cfg!(feature = "appliance");
            let primary = if physical {
                "1.1.1.1:443"
            } else if _vm
                && fs::read_to_string("/tmp/vx-primary").is_ok_and(|v| v.trim() == "198.51.100.3")
            {
                "198.51.100.3:80"
            } else {
                "198.51.100.2:80"
            };
            (wan, dns) = tokio::join!(reachable(primary), reachable(&dns_addr));
            if physical && !wan {
                wan = reachable("8.8.8.8:443").await;
            }
            if _vm && std::path::Path::new("/sys/class/net/vxwan1").exists() {
                wan = fs::metadata("/tmp/vx-path")
                    .and_then(|m| m.modified())
                    .is_ok_and(|m| m.elapsed().is_ok_and(|age| age.as_secs() < 10))
                    && fs::read_to_string("/tmp/vx-path")
                        .is_ok_and(|s| matches!(s.trim(), "01" | "10" | "11"));
            }
            healthy = if wan && dns {
                healthy.saturating_add(1)
            } else {
                0
            };
            last_probe = Instant::now();
        }
        let ready = healthy >= 2;
        let needed = app
            .run(|s, _| {
                Ok(s.db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM customers WHERE quota>0) OR (SELECT idle>0 FROM connection_rules)",
                    [],
                    |r| r.get::<_, bool>(0),
                )?)
            })
            .await
            .unwrap_or(true);
        #[cfg(all(feature = "vm-router", target_os = "linux"))]
        let sample = if _vm && needed {
            tokio::task::spawn_blocking(appliance::sample)
                .await
                .ok()
                .and_then(|v| v.ok())
        } else {
            None
        };
        #[cfg(not(all(feature = "vm-router", target_os = "linux")))]
        let sample: Option<Vec<i64>> = {
            let _ = needed;
            None
        };
        let mut pending_watch = watch.clone();
        let prior = previous.clone();
        let incumbent = admitted.clone();
        let state=app.run(move|s,n|{
            let mut next=prior.clone();
            if let Some(values)=&sample {
                let tx=s.db.transaction()?;
                for (i,item) in prior.iter().enumerate(){
                    if let Some((id,base))=item{pricing::debit(&tx,id,values[i].saturating_sub(*base))?;}
                }
                tx.commit()?;
                next.fill(None);
            }else if !needed {next.fill(None);}
            let (clients,names)=lease_data();
            let leases:Vec<_>=clients.keys().copied().collect();
            let net=&mut s.network;
            net.bindings.retain(|ip,_|clients.get(ip).is_some_and(|mac|net.identities.get(ip)==Some(mac)));
            let changed=s.network.names!=names||s.network.wan!=wan||s.network.dns!=dns||s.network.leases!=leases;
            s.network.names=names;s.network.wan=wan;s.network.dns=dns;s.network.leases=leases;
            let ready=ready && s.network.bindings.keys().all(|ip|s.network.leases.contains(ip));
            let entered_hold = !ready && network::set_hold(&mut s.db, true, n)?;
            let moved=pending_watch.tick(&mut s.db,&s.network,n,first(),sample.as_deref())?;
            let mut rates=[(4000,1000);128];
            let mut ttl=[0i64;128];let mut exempt=[false;128];
            for (&ip,id) in &s.network.bindings{
                let k=usize::from(ip-first());
                if !s.network.leases.contains(&ip){continue}
                if s.db.query_row("SELECT EXISTS(SELECT 1 FROM restrictions WHERE customer=?1 OR mac=?2)",rusqlite::params![id,clients.get(&ip)],|r|r.get::<_,bool>(0))?{continue}
                let (quota,deadline):(i64,i64)=s.db.query_row("SELECT quota,deadline_ms FROM customers WHERE id=?1",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
                if quota>0{
                    let Some(values)=&sample else{continue};
                    next[k]=Some((id.clone(),values[k]));
                }
                let (skip,left):(bool,i64)=s.db.query_row(
                    "SELECT EXISTS(SELECT 1 FROM pool_exempt WHERE customer=c.id),CASE WHEN paused THEN 0 WHEN (SELECT held FROM link) THEN remaining ELSE max(0,remaining-max(0,?2-checkpoint)) END
                     FROM customers c JOIN bandwidth b ON c.id=b.customer WHERE c.id=?1",
                    rusqlite::params![id,n],|r|Ok((r.get(0)?,r.get(1)?)))?;
                rates[k]=crate::pricing::effective(&s.db,id)?;exempt[k]=skip;
                if ready{ttl[k]=if deadline>0{left.min((deadline-n).max(0))}else{left}}
            }
            let (down,up):(u32,u32)=s.db.query_row("SELECT down,up FROM operations",[],|r|Ok((r.get(0)?,r.get(1)?)))?;
            let mut selected=incumbent;
            let mut limited=false;
            if ready{
                let members=s.network.bindings.iter().map(|(&ip,id)|(usize::from(ip-first()),id.clone())).collect::<Vec<_>>();
                limited=admit(&mut s.db,n,&members,&mut ttl,&mut selected,limit)?;
            }
            share(&mut rates,&ttl,&exempt,down,up);
            Ok((rates, ttl, changed || entered_hold || moved || limited, ready,next,pending_watch,selected))
        }).await;
        let (rates, ttl, changed, ready, next, updated_watch, selected) = state.unwrap_or((
            [(4000, 1000); 128],
            [0; 128],
            false,
            false,
            previous,
            Default::default(),
            admitted,
        ));
        admitted = selected;
        watch = updated_watch;
        previous = next;
        let success = matches!(
            tokio::task::spawn_blocking(move || {
                #[cfg(all(feature = "vm-router", target_os = "linux"))]
                if _vm {
                    return appliance::push(rates, ttl);
                }
                if current != Some(rates) {
                    shape(rates, false)?;
                }
                apply(ttl)
            })
            .await,
            Ok(Ok(()))
        );
        current = if success { Some(rates) } else { None };
        let result = app
            .run(move |s, n| {
                let change = network::set_hold(&mut s.db, !ready || !success, n)?;
                let applied = s.network.applied != success;
                s.network.applied = success;
                Ok(change || changed || applied)
            })
            .await;
        if matches!(result, Ok(true)) {
            app.updates.send_replace(());
        }
        tokio::select! {_=changes.changed()=>{},_=tokio::time::sleep(Duration::from_millis(550))=>{}}
    }
}

// The privileged VM helper accepts only bounded rates and short grants.
// The web process cannot provide paths, network names or command arguments.
#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub mod appliance {
    use super::*;
    use std::io::{Read, Write};
    use std::os::unix::{
        fs::PermissionsExt,
        net::{UnixListener, UnixStream},
    };
    const SOCK: &str = "/var/run/vx-policy.sock";
    type Policy = (Vec<(u32, u32)>, Vec<i64>);
    fn check() -> std::io::Result<()> {
        let (wan, lan, (base, _, size, lan_prefix, _)) = crate::setup::activation()?;
        if lan_prefix != prefix()
            || wan != "vxwan0"
            || lan != "vxlan0"
            || first() != base
            || count() != usize::from(size)
        {
            return Err(std::io::Error::other("wrong VM profile"));
        }
        Ok(())
    }
    pub fn read_meter() -> std::io::Result<Vec<i64>> {
        read_table("vx_meter")
    }
    fn read_table(table: &str) -> std::io::Result<Vec<i64>> {
        let output = Command::new(if std::path::Path::new("/usr/sbin/nft").exists() {
            "/usr/sbin/nft"
        } else {
            "/sbin/nft"
        })
        .args(["list", "table", "inet", table])
        .output()?;
        if !output.status.success() {
            return Err(std::io::Error::other("meter unavailable"));
        }
        let mut totals = vec![0i64; count()];
        let mut seen = vec![0u8; count()];
        for line in String::from_utf8_lossy(&output.stdout).lines() {
            let parts = line.split_whitespace().collect::<Vec<_>>();
            if let [
                "ip",
                direction,
                address,
                "counter",
                "packets",
                _,
                "bytes",
                bytes,
                "return",
                ..,
            ] = parts.as_slice()
            {
                let Some(host) = address
                    .strip_prefix(&format!("{}.", prefix()))
                    .and_then(|v| v.parse::<u8>().ok())
                    .and_then(|ip| ip.checked_sub(first()))
                else {
                    continue;
                };
                let index = usize::from(host);
                if index >= count() {
                    continue;
                }
                if let Ok(value) = bytes.parse::<u64>() {
                    totals[index] = totals[index].saturating_add(value.min(i64::MAX as u64) as i64);
                    seen[index] |= match *direction {
                        "saddr" => 1,
                        "daddr" => 2,
                        _ => 0,
                    };
                }
            }
        }
        if seen.iter().any(|n| *n != 3) {
            return Err(std::io::Error::other("incomplete traffic sample"));
        }
        Ok(totals)
    }
    #[test]
    fn isolated_guest_meter_drives_idle_pause() {
        if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
            return;
        }
        assert!(crate::vm_disk::fixture() && !std::path::Path::new("/sys/class/net/eth0").exists());
        let address = format!("{}.{}", prefix(), first());
        let cidr = format!("{address}/32");
        let mut rules = String::from(
            "table inet vx_idle_test {\n chain sample { type filter hook output priority 0; policy accept;\n",
        );
        for i in 0..count() {
            let ip = format!("{}.{}", prefix(), usize::from(first()) + i);
            rules += &format!("ip saddr {ip} counter return\nip daddr {ip} counter return\n");
        }
        rules += " }\n}\n";
        let file = "/tmp/vx-idle-test.nft";
        std::fs::write(file, rules).unwrap();
        let run = |cmd: &str, args: &[&str]| {
            assert!(Command::new(cmd).args(args).status().unwrap().success())
        };
        run("ip", &["addr", "add", &cidr, "dev", "lo"]);
        run("nft", &["-f", file]);
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch(
            "INSERT INTO customers(id,checkpoint,remaining) VALUES('idle',0,300000);
          INSERT INTO device_links VALUES('idle','02:00:00:00:00:02','192.0.2.2',0);
          UPDATE connection_rules SET absent=0,idle=30,resume=0;",
        )
        .unwrap();
        let mut net = network::Network {
            leases: vec![first()],
            ..Default::default()
        };
        net.bindings.insert(first(), "idle".into());
        let mut watch = presence::Watch::default();
        let sock = std::net::UdpSocket::bind(format!("{address}:0")).unwrap();
        sock.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut last = 0;
        for now in (0..=70000).step_by(5000) {
            if now <= 40000 {
                sock.send_to(&[42; 256], sock.local_addr().unwrap())
                    .unwrap();
                assert_eq!(sock.recv(&mut [0; 256]).unwrap(), 256);
            }
            let meter = read_table("vx_idle_test").unwrap();
            if now <= 40000 {
                assert!(meter[0] > last)
            } else {
                assert_eq!(meter[0], last)
            }
            last = meter[0];
            assert_eq!(
                watch
                    .tick(&mut db, &net, now, first(), Some(&meter))
                    .unwrap(),
                now == 70000
            );
        }
        let view = ledger::view(&db, "idle", 75000).unwrap();
        assert_eq!(view["paused"], true);
        assert_eq!(view["remaining_ms"], 230000);
        run("nft", &["delete", "table", "inet", "vx_idle_test"]);
        run("ip", &["addr", "del", &cidr, "dev", "lo"]);
    }
    pub fn sample() -> std::io::Result<Vec<i64>> {
        let mut s = UnixStream::connect(SOCK)?;
        s.set_read_timeout(Some(Duration::from_secs(2)))?;
        s.write_all(b"meter")?;
        s.shutdown(std::net::Shutdown::Write)?;
        let data: Vec<i64> = serde_json::from_reader(Read::take(s, 4096))?;
        if data.len() != count() {
            return Err(std::io::Error::other("wrong counter size"));
        }
        Ok(data)
    }
    fn set_guest_time(target: i64) -> std::io::Result<()> {
        use std::time::{SystemTime, UNIX_EPOCH};
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_err(std::io::Error::other)?
            .as_millis() as i64;
        if !crate::vm_disk::fixture() || now.abs_diff(target) > 300000 || target < 1_600_000_000_000
        {
            return Err(std::io::Error::other("invalid guest time"));
        }
        let mut ts: libc::timespec = unsafe { std::mem::zeroed() };
        ts.tv_sec = (target / 1000).try_into().map_err(std::io::Error::other)?;
        ts.tv_nsec = ((target % 1000) * 1000000) as _;
        // SAFETY: the timestamp is initialized, range checked, and only used for this call.
        if unsafe { libc::clock_settime(libc::CLOCK_REALTIME, &ts) } != 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
    pub fn send_clock(target: i64) -> std::io::Result<()> {
        if !crate::power::available() {
            return Err(std::io::Error::other("VM required"));
        }
        request_ack(format!("site-clock:{target}").as_bytes())
    }
    #[test]
    fn isolated_guest_clock_roundtrip() {
        use std::time::{Instant, SystemTime, UNIX_EPOCH};
        if !crate::vm_disk::fixture() {
            return;
        }
        let now = || {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_millis() as i64
        };
        let start = Instant::now();
        let old = now();
        assert!(set_guest_time(old + 400000).is_err());
        set_guest_time(old + 2500).unwrap();
        let changed = now();
        set_guest_time(old + start.elapsed().as_millis() as i64).unwrap();
        assert!(changed >= old + 2400);
    }
    fn set_label(name: &str) -> std::io::Result<()> {
        if !crate::vm_disk::fixture() || !crate::setup::valid_label(name) {
            return Err(std::io::Error::other("invalid guest hostname"));
        }
        fs::write("/proc/sys/kernel/hostname", name.as_bytes())
    }

    #[test]
    fn guest_label_roundtrip() {
        if !crate::vm_disk::fixture() {
            return;
        }
        let path = "/proc/sys/kernel/hostname";
        let old = fs::read_to_string(path).unwrap();
        assert!(set_label("host\nname").is_err());
        assert!(set_label("-bad").is_err());
        assert_eq!(fs::read_to_string(path).unwrap(), old);
        set_label("branch-2").unwrap();
        let actual = fs::read_to_string(path);
        fs::write(path, old.trim()).unwrap();
        assert_eq!(actual.unwrap().trim(), "branch-2");
    }

    pub fn send_label(name: &str) -> std::io::Result<()> {
        if !crate::power::available() || !crate::setup::valid_label(name) {
            return Err(std::io::Error::other("invalid guest hostname"));
        }
        request_ack(format!("site-label:{name}").as_bytes())
    }
    pub fn power(reboot: bool) -> std::io::Result<()> {
        if !crate::power::available() {
            return Err(std::io::Error::other("VM only"));
        }
        request_ack(if reboot { b"restart-vm" } else { b"halt-vm" })
    }
    fn request_ack(request: &[u8]) -> std::io::Result<()> {
        let mut stream = UnixStream::connect(SOCK)?;
        stream.set_read_timeout(Some(Duration::from_secs(3)))?;
        stream.write_all(request)?;
        stream.shutdown(std::net::Shutdown::Write)?;
        let mut ack = [0];
        stream.read_exact(&mut ack)?;
        if ack != *b"1" {
            return Err(std::io::Error::other("guest request rejected"));
        }
        Ok(())
    }
    pub fn serve() -> std::io::Result<()> {
        check()?;
        let _ = fs::remove_file(SOCK);
        let listener = UnixListener::bind(SOCK)?;
        fs::set_permissions(SOCK, fs::Permissions::from_mode(0o666))?;
        apply([0; 128])?;
        let plan = queues::staged()?;
        shape_plan([(4000, 1000); 128], true, &plan)?;
        let mut last = None;
        for mut stream in listener.incoming().flatten() {
            let mut peer = std::mem::MaybeUninit::<libc::ucred>::uninit();
            let mut len = std::mem::size_of::<libc::ucred>() as libc::socklen_t;
            use std::os::fd::AsRawFd;
            // SAFETY: the kernel fills the credential structure for this connected Linux socket.
            let valid = unsafe {
                libc::getsockopt(
                    stream.as_raw_fd(),
                    libc::SOL_SOCKET,
                    libc::SO_PEERCRED,
                    peer.as_mut_ptr().cast(),
                    &mut len,
                ) == 0
                    && len as usize == std::mem::size_of::<libc::ucred>()
                    && peer.assume_init().uid == 65534
            };
            if !valid {
                continue;
            }
            stream.set_read_timeout(Some(Duration::from_secs(1)))?;
            let mut bytes = Vec::new();
            if Read::by_ref(&mut stream)
                .take(4096)
                .read_to_end(&mut bytes)
                .is_err()
            {
                continue;
            }
            if let Some(raw) = bytes.strip_prefix(b"site-clock:") {
                if let Ok(text) = std::str::from_utf8(raw)
                    && let Ok(ms) = text.parse::<i64>()
                    && set_guest_time(ms).is_ok()
                {
                    let _ = stream.write_all(b"1");
                }
                continue;
            }
            if let Some(raw) = bytes.strip_prefix(b"site-label:") {
                if let Ok(label) = std::str::from_utf8(raw)
                    && set_label(label).is_ok()
                {
                    let _ = stream.write_all(b"1");
                }
                continue;
            }
            if bytes == b"restart-vm" || bytes == b"halt-vm" {
                // The validated running interfaces remain active until reboot. A staged
                // profile may already describe the next boot's different addresses.
                if !crate::vm_disk::fixture()
                    || !std::path::Path::new("/sys/class/net/vxwan0").exists()
                    || !std::path::Path::new("/sys/class/net/vxlan0").exists()
                {
                    continue;
                }
                let cmd = if bytes == b"restart-vm" {
                    "/sbin/reboot"
                } else {
                    "/sbin/poweroff"
                };
                if !std::path::Path::new(cmd).is_file() || stream.write_all(b"1").is_err() {
                    continue;
                }
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(2));
                    if crate::vm_disk::fixture() {
                        let _ = Command::new("/bin/sync").status();
                        let _ = Command::new(cmd).status();
                    }
                });
                continue;
            }
            if bytes == b"meter" {
                if let Ok(sample) = read_meter() {
                    let _ = serde_json::to_writer(&stream, &sample);
                }
                continue;
            }
            let Ok((rates, ttl)) = serde_json::from_slice::<Policy>(&bytes) else {
                continue;
            };
            let (Ok(rates), Ok(ttl)) = (Rates::try_from(rates), <[i64; 128]>::try_from(ttl)) else {
                continue;
            };
            if rates
                .iter()
                .any(|(d, u)| !(128..=100000).contains(d) || !(128..=100000).contains(u))
                || ttl.iter().any(|n| !(0..=3000).contains(n))
            {
                continue;
            }
            if last != Some(rates) {
                last = None;
                if shape_plan(rates, false, &plan).is_err() {
                    continue;
                }
                last = Some(rates);
            }
            if apply(ttl).is_ok() {
                let _ = stream.write_all(b"1");
            }
        }
        Ok(())
    }
    pub fn push(rates: Rates, ttl: [i64; 128]) -> std::io::Result<()> {
        let mut s = UnixStream::connect(SOCK)?;
        s.set_read_timeout(Some(Duration::from_secs(3)))?;
        serde_json::to_writer(&s, &(&rates[..], &ttl.map(|v| v.clamp(0, 3000))[..]))?;
        s.shutdown(std::net::Shutdown::Write)?;
        let mut byte = [0];
        s.read_exact(&mut byte)?;
        if byte != *b"1" {
            return Err(std::io::Error::other("policy rejected"));
        }
        Ok(())
    }
    pub async fn start(app: App) -> std::io::Result<()> {
        check()?;
        if std::path::Path::new("/sys/class/net/vxmgmt0").exists()
            || std::env::var("VX_DIRECT").as_deref() == Ok("1")
        {
            crate::tls::start(app.clone()).await?;
            app.run(|s, n| crate::setup::apply_label(s, n))
                .await
                .map_err(|_| std::io::Error::other("site label failed"))?;
            crate::setup::watch_ports(app.clone());
        }
        push([(4000, 1000); 128], [0; 128])?;
        launch(app, true).await
    }
}

#[test]
fn dhcp_names_follow_active_lease_not_previous_address() {
    let lease = "101 02:00:00:00:00:02 10.0.0.20 Desk-A *\n99 02:00:00:00:00:03 10.0.0.21 expired *\n101 02:00:00:00:00:04 10.0.0.22 <x> *";
    let (mac, names) = parse_devices(lease, 100, "10.0.0", 20, 8);
    assert_eq!(mac.len(), 2);
    assert_eq!(names.len(), 1);
    assert_eq!(names[&20], "Desk-A");
    let reassigned = format!("{lease}\n102 02:00:00:00:00:02 10.0.0.20 * *");
    assert!(
        parse_devices(&reassigned, 100, "10.0.0", 20, 8)
            .1
            .is_empty()
    );
}

fn share(rates: &mut [(u32, u32)], ttl: &[i64], exempt: &[bool], down: u32, up: u32) {
    let members = ttl
        .iter()
        .zip(exempt)
        .enumerate()
        .filter(|(_, (time, skip))| **time > 0 && !**skip);
    let count = members.clone().count() as u32;
    if down == 0 || count == 0 {
        return;
    }
    for (i, _) in members {
        let rate = &mut rates[i];
        rate.0 = rate.0.min(down / count);
        rate.1 = rate.1.min(up / count);
    }
}
#[test]
fn pool_only_counts_active_participants() {
    let mut rates = [(50000, 50000), (500, 25000), (50000, 50000), (50000, 50000)];
    share(
        &mut rates,
        &[1, 2, 0, 3],
        &[false, false, false, true],
        40000,
        20000,
    );
    assert_eq!(
        rates,
        [(20000, 10000), (500, 10000), (50000, 50000), (50000, 50000)]
    );
}

fn admit(
    db: &mut Connection,
    n: i64,
    members: &[(usize, String)],
    ttl: &mut [i64],
    incumbent: &mut std::collections::BTreeSet<String>,
    limit: usize,
) -> Result<bool> {
    let mut active: Vec<_> = members.iter().filter(|(i, _)| ttl[*i] > 0).collect();
    active.sort_by_key(|(i, id)| (!incumbent.contains(id), *i));
    *incumbent = active
        .iter()
        .take(limit)
        .map(|(_, id)| id.clone())
        .collect();
    if active.len() <= limit {
        return Ok(false);
    }
    let tx = db.transaction()?;
    ledger::checkpoint(&tx, n)?;
    for (i, id) in active.into_iter().skip(limit) {
        ttl[*i] = 0;
        tx.execute("UPDATE customers SET paused=1,revision=revision+1,checkpoint=?1 WHERE id=?2 AND remaining>0 AND NOT paused",rusqlite::params![n,id])?;
    }
    shop::log(
        &tx,
        n,
        "Gateway",
        "Session capacity reached; excess time paused",
        None,
    )?;
    tx.commit()?;
    Ok(true)
}
#[test]
fn concurrent_cap_preserves_incumbent_and_credit() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused) VALUES('a',0,90000,0),('b',0,90000,0);").unwrap();
    let members = vec![(0, "a".into()), (1, "b".into())];
    let mut selected = std::collections::BTreeSet::from(["b".into()]);
    let mut ttl = [80000, 80000];
    assert!(admit(&mut db, 10000, &members, &mut ttl, &mut selected, 1).unwrap());
    assert_eq!(ttl, [0, 80000]);
    let frozen = ledger::view(&db, "a", 30000).unwrap();
    assert_eq!(frozen["paused"], true);
    assert_eq!(frozen["remaining_ms"], 80000);
    assert!(!admit(&mut db, 30000, &members, &mut [0, 0], &mut selected, 1).unwrap());
    assert!(selected.is_empty());
}

#[cfg(all(test, feature = "vm-router", target_os = "linux"))]
#[test]
fn guest_shared_pool_under_contention() {
    if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
        return;
    }
    assert!(crate::vm_disk::fixture() && !std::path::Path::new("/sys/class/net/eth0").exists());
    use std::net::UdpSocket;
    use std::time::{Duration, Instant};
    struct Clear;
    impl Drop for Clear {
        fn drop(&mut self) {
            let _ = run_batch("qdisc del dev lo root\n");
        }
    }
    for (dev, field) in [("vxlan0", "dst"), ("vxwan0", "src")] {
        let mut rates = [(5000, 5000); 128];
        let mut ttl = [0; 128];
        ttl[0] = 3000;
        ttl[1] = 3000;
        share(&mut rates, &ttl, &[false; 128], 512, 512);
        assert_eq!(rates[0], (256, 256));
        let commands = shape_batch(rates, true, &queues::Plan::default()).unwrap();
        let plan = commands
            .lines()
            .filter(|s| s.contains(dev))
            .map(|s| {
                s.replace(dev, "lo").replace(
                    &format!("ip {field} {}.", prefix()),
                    &format!("ip {field} 127.0.0."),
                )
            })
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        let _clear = Clear;
        run_batch(&plan).unwrap();
        let mut streams = Vec::new();
        for ip in [2, 3] {
            let endpoint = |x| std::net::SocketAddrV4::new([127, 0, 0, x].into(), 0);
            let sender = UdpSocket::bind(endpoint(if field == "src" { ip } else { 1 })).unwrap();
            let receiver = UdpSocket::bind(endpoint(if field == "dst" { ip } else { 1 })).unwrap();
            receiver.set_nonblocking(true).unwrap();
            sender.connect(receiver.local_addr().unwrap()).unwrap();
            streams.push((sender, receiver));
        }
        let mut bytes = [0u64; 2];
        let start = Instant::now();
        while start.elapsed() < Duration::from_secs(4) {
            for (index, (tx, rx)) in streams.iter().enumerate() {
                for _ in 0..4 {
                    let _ = tx.send(&[1; 1024]);
                }
                while let Ok(n) = rx.recv(&mut [0; 1100]) {
                    bytes[index] += n as u64;
                }
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let ms = start.elapsed().as_millis() as u64;
        let speeds = bytes.map(|size| 8 * size / ms);
        assert!(
            speeds.iter().all(|speed| (120..=320).contains(speed)),
            "{field}: {speeds:?} kbit/s"
        );
        assert!(speeds[0].abs_diff(speeds[1]) < 90, "{field}: {speeds:?}");
    }
}
