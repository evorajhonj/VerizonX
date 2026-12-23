mod access;
mod account;
mod auth;
mod business;
mod calendar;
mod controls;
mod customers;
mod expansion;
mod insights;
mod ledger;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod maintenance;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod native_reader;
#[cfg(feature = "net-lab")]
mod net_lab;
mod network;
mod power;
mod presence;
mod pricing;
mod queues;
mod reader;
mod setup;
mod shop;
mod slot_policy;
mod snapshots;
mod stations;
mod system_log;
#[cfg(test)]
mod tests;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod tls;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod update;
mod vlans;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod vm_disk;
#[cfg(all(feature = "vm-router", target_os = "linux"))]
mod vm_probe;

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, Request, State},
    http::{HeaderMap, Method, StatusCode, header},
    middleware::{self, Next},
    response::{Html, IntoResponse, Redirect, Response, Sse, sse::Event},
    routing::{get, post},
};
use include_dir::{Dir, include_dir};
use rand::{RngCore, rngs::OsRng};
use rusqlite::Connection;
use serde_json::{Value, json};
use std::{
    convert::Infallible,
    fs,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};
use tokio::sync::{Semaphore, watch};

static ADMIN: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../../ui/admin/dist");
const ADMIN_COOKIE: &str = "vx2_owner";
const DEVICE: &str = "vx2_customer";

#[derive(Debug, PartialEq)]
enum Error {
    Invalid,
    Unauthorized,
    Banned,
    Conflict,
    WaitingDhcp,
    ActiveBrowser,
    Busy,
    Limited,
    Voucher,
    Outage,
    Internal,
}
type Result<T> = std::result::Result<T, Error>;
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        eprintln!("SQLite: {:?}", e.sqlite_error_code());
        Self::Internal
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, reason) = match self {
            Error::Banned => (403, "Access blocked. Contact the operator."),
            Error::Voucher => (400, "Voucher invalid, expired or already used."),
            Error::Invalid => (400, "Invalid request"),
            Error::Unauthorized => (401, "Sign-in or setup verification failed"),
            Error::WaitingDhcp => (425, "Connecting to hotspot…"),
            Error::ActiveBrowser => (409, "Use the original browser for this WiFi session."),
            Error::Conflict => (409, "State changed. Refresh and try again."),
            Error::Busy => (409, "Coin slot busy"),
            Error::Outage => (503, "Connection unavailable. Credit is protected."),
            Error::Limited => (429, "Too many attempts. Wait a minute."),
            Error::Internal => (500, "Local storage unavailable"),
        };
        (
            StatusCode::from_u16(status).unwrap(),
            Json(json!({"error":reason})),
        )
            .into_response()
    }
}
fn random_id() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

struct Store {
    traffic: Option<(i64, Value)>,
    pending: Option<String>,
    network: network::Network,
    db: Connection,
    proof: PathBuf,
    _lock: fs::File,
}
#[derive(Clone)]
struct App {
    reader: reader::Monitor,
    store: Arc<Mutex<Store>>,
    start: Instant,
    epoch: i64,
    gate: Arc<Semaphore>,
    updates: watch::Sender<()>,
}
impl App {
    fn open(dir: PathBuf) -> std::result::Result<Self, Box<dyn std::error::Error>> {
        fs::create_dir_all(&dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))?;
        }
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(dir.join("gateway.lock"))?;
        lock.try_lock()?;
        let epoch = SystemTime::now().duration_since(UNIX_EPOCH)?.as_millis() as i64;
        let mut db = Connection::open(dir.join("lab-v2.sqlite3"))?;
        ledger::initialize(&mut db, epoch).map_err(|_| "Cannot initialize v2 lab database")?;
        if setup::on_appliance() {
            stations::main_only(&mut db, epoch).map_err(|_| "Main reader initialization failed")?;
        }
        slot_policy::load(&db, &dir).map_err(|_| "Invalid coin policy")?;
        let proof = dir.join("enrollment.txt");
        if !setup::on_appliance() && !auth::ready(&db).map_err(|_| "Missing setup state")? {
            let _ = fs::remove_file(&proof);
            let mut options = fs::OpenOptions::new();
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            use std::io::Write;
            options
                .create_new(true)
                .write(true)
                .open(&proof)?
                .write_all(random_id().as_bytes())?;
            println!("First-owner code file: {}", proof.display());
        }
        Ok(Self {
            reader: Default::default(),
            store: Arc::new(Mutex::new(Store {
                traffic: None,
                pending: None,
                db,
                network: Default::default(),
                proof,
                _lock: lock,
            })),
            start: Instant::now(),
            epoch,
            gate: Arc::new(Semaphore::new(1)),
            updates: watch::channel(()).0,
        })
    }
    async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Store, i64) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let permit = self
            .gate
            .clone()
            .acquire_owned()
            .await
            .map_err(|_| Error::Internal)?;
        let this = self.clone();
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let mut s = this.store.lock().map_err(|_| Error::Internal)?;
            let now = this.epoch + this.start.elapsed().as_millis() as i64;
            let expired = ledger::expire(&s.db, now)?;
            let pending = s.pending.clone();
            if slot_policy::auto(&mut s.db, pending.as_deref(), now)? > 0 || expired > 0 {
                this.updates.send_replace(());
            }
            f(&mut s, now)
        })
        .await
        .map_err(|_| Error::Internal)?
    }
    async fn status(&self, admin: String) -> Result<Value> {
        let mut data = self
            .run(move |s, n| {
                auth::authorized(&s.db, &admin, n)?;
                let mut report = ledger::stats(&s.db, n)?;
                report["network"] = network::report(&s.db, &s.network, n)?;
                report["access"] = json!(access::current(s)?);
                report["equipment"] = expansion::list(&s.db)?;
                report["fabric"] = json!(expansion::current(s)?);
                report["vlans"] = json!(vlans::current(s)?);
                report["queues"] = json!(queues::current(s)?);
                report["presence"] = json!(presence::read(&s.db)?);
                report["serial_config"] = json!(reader::config(&s.db)?);
                let adapters = setup::serial_adapters();
                report["serial_ports"] = json!(adapters.keys().collect::<Vec<_>>());
                report["serial_adapters"] = json!(adapters);
                report["pulse_map"] = json!(reader::mapping(&s.db)?);
                report["station_lock"] = json!(s.db.query_row(
                    "SELECT locked FROM station_switch",
                    [],
                    |r| r.get::<_, bool>(0)
                )?);
                report["slot"] = json!(slot_policy::read(&s.db)?);
                report["policy"] = json!(controls::policy(&s.db)?);
                report["system"] = controls::diagnostics(&s.db)?;
                report["calendar"] = json!(calendar::read(s)?);
                report["system"]["clock"] = json!(n);
                report["system"]["themes"] = controls::themes(&s.db)?;
                #[cfg(all(feature = "vm-router", target_os = "linux"))]
                if power::available() || vm_disk::appliance() {
                    report["system"]["updates"] = update::catalog();
                }
                report["system"]["schedule"] = json!(snapshots::read(s)?);
                report["system"]["firmware"] =
                    json!(std::path::Path::new("/tmp/vx-state-mounted").exists());
                report["system"]["edge"] =
                    json!(controls::edge(&s.proof.with_file_name("dhcp.conf"))?);
                report["system"]["dhcp"] = json!(controls::dhcp(s)?);
                report["stations"] = stations::list(&s.db, true)?;
                report["shop"] = shop::report(&s.db, n)?;
                Ok(report)
            })
            .await?;
        data["power"] = json!(power::available());
        data["interfaces"] = insights::interfaces();
        data["uptime"] = json!(self.start.elapsed().as_secs());
        data["version"] = json!(env!("CARGO_PKG_VERSION"));
        data["architecture"] = json!(std::env::consts::ARCH);
        data["bench"] = json!(self.reader.lock().map_err(|_| Error::Internal)?.clone());
        Ok(data)
    }
}

#[derive(Clone)]
struct Management;
#[derive(Clone)]
struct PortalAdmin(String);
#[derive(Clone)]
struct PrivateLan;
async fn protect(mut req: Request, next: Next) -> Response {
    let private = req.extensions().get::<PrivateLan>().is_some();
    if private {
        let Some(peer) = req.extensions().get::<axum::extract::ConnectInfo<std::net::SocketAddr>>().map(|p| p.0) else {
            return StatusCode::FORBIDDEN.into_response();
        };
        let permitted = setup::on_appliance() && fs::read_to_string("/tmp/vx-private-admin")
            .ok().is_some_and(|line| {
                let mut parts = line.split_whitespace();
                let ip = peer.ip().to_string();
                let mac = parts.next().unwrap_or("");
                if parts.next() != Some(ip.as_str()) { return false; }
                let until = parts.next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
                let uptime = fs::read_to_string("/proc/uptime").unwrap_or_default();
                let now = uptime.split('.').next().and_then(|x| x.parse::<u64>().ok()).unwrap_or(u64::MAX);
                now < until && fs::read_to_string("/tmp/vx-dhcp.leases").unwrap_or_default().lines()
                    .any(|l| l.split_whitespace().skip(1).take(2).eq([mac,ip.as_str()]))
            });
        if !permitted {
            return if req.method()==Method::GET && matches!(req.uri().path(), "/admin"|"/admin/") {
                Html(include_str!("../../../ui/customer/mobile-admin.html").replace("{{IP}}",&peer.ip().to_string())).into_response()
            } else { StatusCode::FORBIDDEN.into_response() };
        }
        req.extensions_mut().insert(peer);
    }
    let h = req.headers();
    let host = h
        .get(header::HOST)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let secure = req.extensions().get::<Management>().is_some();
    let scheme = if secure && !private { "https" } else { "http" };
    let valid_host = if secure {
        match req.extensions().get::<PortalAdmin>() {
            Some(endpoint) => host == endpoint.0,
            None => host == "10.15.0.1:8788",
        }
    } else {
        matches!(host.split(':').next(), Some("localhost" | "127.0.0.1"))
    };
    if !valid_host
        || h.get(header::ORIGIN)
            .is_some_and(|v| v != format!("{scheme}://{host}").as_str())
        || (req.method() == Method::POST && h.get("x-vx2").is_none_or(|v| v != "local"))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut res = next.run(req).await;
    if secure && !private
        && let Some(cookie) = res.headers_mut().get_mut(header::SET_COOKIE)
        && let Ok(s) = cookie.to_str()
    {
        *cookie = format!("{s}; Secure").parse().unwrap();
    }
    res.headers_mut()
        .insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    res.headers_mut()
        .insert(header::X_FRAME_OPTIONS, "DENY".parse().unwrap());
    res
}
fn cookie(name: &str, value: &str, age: u32) -> Response {
    (
        [(
            header::SET_COOKIE,
            format!("{name}={value}; Path=/api/v2; Max-Age={age}; HttpOnly; SameSite=Strict"),
        )],
        Json(json!({"ok":true})),
    )
        .into_response()
}
async fn bootstrap(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let id = auth::identity(&h, ADMIN_COOKIE).ok();
    a.run(move|s,n|{
        let viewer=match &id{Some(k)=>business::viewer(&s.db,k,n)?,None=>false};
        Ok(Json(json!({"plug_play":setup::on_appliance(),"configured":auth::ready(&s.db)?,"viewer":viewer,"signed_in":viewer||id.is_some_and(|v|auth::authorized(&s.db,&v,n).is_ok())})))
    }).await
}
async fn login(
    State(a): State<App>,
    h: HeaderMap,
    management: Option<axum::Extension<Management>>,
    peer: Option<axum::Extension<std::net::SocketAddr>>,
    shared: Option<axum::Extension<PortalAdmin>>,
    private: Option<axum::Extension<PrivateLan>>,
    Json(mut c): Json<auth::Credentials>,
) -> Result<Response> {
    c.device = account::device(&h);
    let token = a
        .run(move |s, n| {
            let token = if setup::on_appliance() && !auth::ready(&s.db)? {
                if management.is_none() || peer.is_none() || (shared.is_some() && private.is_none())
                    || c.setup_code.take().as_deref() != Some("admin/admin") {
                    return Err(Error::Unauthorized);
                }
                auth::login_inner(&mut s.db, &s.proof, c, n, true)?
            } else {
                auth::login(&mut s.db, &s.proof, c, n)?
            };
            if private.is_some() {
                s.db.execute("UPDATE logins SET expires=?1 WHERE digest=?2", rusqlite::params![n+600_000,auth::digest(&token)])?;
            }
            if management.is_some() && auth::authorized(&s.db, &auth::digest(&token), n).is_ok() {
                if setup::confirm_trial(s, n).is_err() {
                    let _ = shop::log(&s.db, n, "System", "Could not confirm port trial", None);
                }
            }
            Ok(token)
        })
        .await?;
    Ok(cookie(ADMIN_COOKIE, &token, 28800))
}
async fn logout(State(a): State<App>, h: HeaderMap) -> Result<Response> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, now| {
        let actor = if business::viewer(&s.db, &id, now)? {
            "Sales viewer"
        } else {
            "Owner"
        };
        if s.db.execute("DELETE FROM logins WHERE digest=?1", [id])? == 1 {
            shop::log(&s.db, now, actor, "Sign out", None)?;
        }
        Ok(())
    })
    .await?;
    a.updates.send_replace(());
    Ok(cookie(ADMIN_COOKIE, "", 0))
}
async fn status(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    Ok(Json(a.status(auth::identity(&h, ADMIN_COOKIE)?).await?))
}
async fn events(State(a): State<App>, h: HeaderMap) -> Result<Response> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    let mut changes = a.updates.subscribe();
    let first = a.status(id.clone()).await?;
    let stream = async_stream::stream! {
       let mut data=first;
       loop {
           yield Ok::<_,Infallible>(Event::default().data(data.to_string()));
           tokio::select!{ _=tokio::time::sleep(Duration::from_secs(5))=>{}, _=changes.changed()=>{} }
           match a.status(id.clone()).await{Ok(next)=>data=next,Err(_)=>break}
       }
    };
    Ok(Sse::new(stream).into_response())
}
async fn pulse(
    State(a): State<App>,
    h: HeaderMap,
    Json(b): Json<ledger::Burst>,
) -> Result<Json<Value>> {
    if a.reader.lock().map_err(|_| Error::Internal)?.billing {
        return Err(Error::Conflict);
    }
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    let v = a
        .run(move |s, n| {
            auth::authorized(&s.db, &id, n)?;
            ledger::accept(&mut s.db, b, n, "simulator")
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(v))
}
async fn identify(State(a): State<App>, h: HeaderMap) -> Result<Response> {
    let existing = auth::identity(&h, DEVICE).ok();
    a.run(move |s, n| {
        if !auth::ready(&s.db)? {
            return Err(Error::Conflict);
        }
        if let Some(id) = existing
            && s.db.query_row(
                "SELECT EXISTS(SELECT 1 FROM customers WHERE id=?1)",
                [id],
                |r| r.get::<_, bool>(0),
            )?
        {
            return Ok(Json(json!({"ok":true})).into_response());
        }
        let token = random_id();
        let tx = s.db.transaction()?;
        tx.execute(
            "INSERT INTO customers(id,checkpoint,created_at,seen) VALUES(?1,?2,?2,?2)",
            rusqlite::params![auth::digest(&token), n],
        )?;
        shop::log(
            &tx,
            n,
            "Portal",
            "Browser registered",
            Some(&auth::digest(&token)),
        )?;
        tx.commit()?;
        Ok(cookie(DEVICE, &token, 31536000))
    })
    .await
}
fn cache_logo(data: &mut Value, h: &HeaderMap) {
    if let Some(icons) = data["studio"]["icons"].as_array() {
        let digest = auth::digest(&icons.iter().filter_map(Value::as_str).collect::<String>());
        if h.get("x-vx-media")
            .is_some_and(|id| id.as_bytes() == digest.as_bytes())
            && let Some(obj) = data["studio"].as_object_mut()
        {
            obj.remove("icons");
        }
        data["media_id"] = json!(digest);
    }
    if let Some(pixels) = data["identity"]["logo"].as_str() {
        let digest = auth::digest(pixels);
        if h.get("x-vx-logo")
            .is_some_and(|id| id.as_bytes() == digest.as_bytes())
            && let Some(obj) = data["identity"].as_object_mut()
        {
            obj.remove("logo");
        }
        data["logo_id"] = json!(digest);
    }
}
async fn customer(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let id = auth::identity(&h, DEVICE)?;
    let monitor = a.reader.clone();
    a.run(move |s, n| {
        s.db.execute(
            "UPDATE customers SET seen=?1 WHERE id=?2 AND seen<=?1-10000",
            rusqlite::params![n, id],
        )?;
        let mut data = ledger::view(&s.db, &id, n)?;
        cache_logo(&mut data, &h);
        let reader = monitor.lock().map_err(|_| Error::Internal)?;
        data["serial"] = json!(reader.billing && data["station"] == 1);
        let selected = data["station"].clone();
        if let Some(rows) = data["stations"].as_array_mut() {
            for row in rows.iter_mut() {
                if row["id"] == 1 {
                    row["offline"] = json!(
                        (cfg!(feature = "appliance") && !reader.billing)
                            || (reader.billing && !reader.online)
                    )
                }
            }
            let offline = rows
                .iter()
                .any(|r| r["id"] == selected && r["offline"] == true);
            data["offline"] = json!(offline);
        }
        data["counting"] =
            json!(s.pending.is_some() && data["lease"]["id"].as_str() == s.pending.as_deref());
        Ok(Json(data))
    })
    .await
}
async fn command(
    State(a): State<App>,
    h: HeaderMap,
    Json(cmd): Json<ledger::Command>,
) -> Result<Json<Value>> {
    customer_command(a, h, cmd, |_, _, _| Ok(())).await
}

async fn customer_command(
    a: App, h: HeaderMap, cmd: ledger::Command,
    bind: impl FnOnce(&mut Store, &str, i64) -> Result<()> + Send + 'static,
) -> Result<Json<Value>> {
    let id = auth::identity(&h, DEVICE)?;
    let monitor = a.reader.clone();
    let v = a
        .run(move |s, n| {
            if !s.db.query_row(
                "SELECT EXISTS(SELECT 1 FROM customers WHERE id=?1)",
                [&id],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(Error::Unauthorized);
            }
            if matches!(&cmd.action, ledger::Action::Select { .. }) {
                return Err(Error::Invalid);
            }
            match &cmd.action {
                ledger::Action::Reserve => {
                    let reader = monitor.lock().map_err(|_| Error::Internal)?;
                    if ((cfg!(feature = "appliance") && !reader.billing)
                        || (reader.billing && !reader.online))
                        && stations::selected(&s.db, &id)? == 1
                    {
                        return Err(Error::Busy);
                    }
                }
                ledger::Action::Finish { lease } | ledger::Action::Cancel { lease }
                    if s.pending.as_ref() == Some(lease) =>
                {
                    return Err(Error::Busy);
                }
                _ => {}
            }
            bind(s, &id, n)?;
            ledger::apply(&mut s.db, &id, cmd, n)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(v))
}

fn asset(name: &str) -> Response {
    let Some(file) = ADMIN.get_file(name) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let mime = match name.rsplit('.').next().unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "svg" => "image/svg+xml",
        "woff2" => "font/woff2",
        "txt" => "text/plain; charset=utf-8",
        _ => return StatusCode::NOT_FOUND.into_response(),
    };
    (
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "no-cache"),
            (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        ],
        file.contents(),
    )
        .into_response()
}

fn router(a: App) -> Router {
    let routes = Router::new();
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    let routes = routes
        .route("/api/v2/github-update", post(update::github::stage));
    routes
        .route(
            "/",
            get(|| async { Html(include_str!("../../../ui/customer/index.html")) }),
        )
        .route("/admin", get(|| async { Redirect::permanent("/admin/") }))
        .route("/admin/", get(|| async { asset("index.html") }))
        .route(
            "/admin/{*file}",
            get(|Path(file): Path<String>| async move { asset(&file) }),
        )
        .route("/api/v2/bootstrap", get(bootstrap))
        .route("/api/v2/account", get(account::read).post(account::write))
        .route("/api/v2/recover", post(account::recover))
        .route("/api/v2/locale", post(setup::set_locale))
        .route("/api/v2/login", post(login))
        .route("/api/v2/logout", post(logout))
        .route("/api/v2/backups/{name}", get(controls::download))
        .route("/api/v2/uploads/{kind}", post(snapshots::upload))
        .route("/api/v2/status", get(status))
        .route("/api/v2/system-log", get(system_log::read))
        .route("/api/v2/reports", get(business::reports))
        .route("/api/v2/sales", get(business::sales))
        .route(
            "/api/v2/controls",
            post(controls::change).layer(DefaultBodyLimit::max(40960)),
        )
        .route("/api/v2/setup", get(setup::get_info).post(setup::save))
        .route("/api/v2/directory", post(network::directory))
        .route("/api/v2/gift", post(shop::gift))
        .route("/api/v2/shop", post(shop::edit))
        .route("/api/v2/coin-policy", post(slot_policy::save))
        .route("/api/v2/probe", post(expansion::probe))
        .route("/api/v2/calendar/clock", post(calendar::apply_clock))
        .route("/api/v2/calendar", post(calendar::save))
        .route(
            "/api/v2/access",
            post(access::save).layer(DefaultBodyLimit::max(16384)),
        )
        .route("/api/v2/queues", post(queues::save))
        .route("/api/v2/power", post(power::submit))
        .route("/api/v2/traffic", get(insights::history))
        .route("/api/v2/insights", post(insights::query))
        .route("/api/v2/business", post(business::manage))
        .route("/api/v2/mcp", post(business::mcp))
        .route("/api/v2/summary", get(business::summary))
        .route("/api/v2/fleet/join", post(business::join))
        .route("/api/v2/fleet", post(business::sync))
        .route("/api/v2/limits", post(network::limits))
        .route("/api/v2/lab/outage", post(network::simulate))
        .route("/api/v2/events", get(events))
        .route("/api/v2/lab/pulse", post(pulse))
        .route("/api/v2/customer", get(customer).post(identify))
        .route("/api/v2/command", post(command))
        .layer(DefaultBodyLimit::max(4096))
        .layer(middleware::from_fn(protect))
        .with_state(a)
}

#[tokio::main(worker_threads = 2)]
async fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    match args.get(1).map(String::as_str) {
        Some(mode @ ("vm-probe-reboot" | "vm-probe-halt")) => {
            if !vm_disk::fixture() {
                return Err("VM required".into());
            }
            use std::os::unix::process::CommandExt;
            let reboot = mode == "vm-probe-reboot";
            let result = std::process::Command::new("/usr/bin/verizonx-gateway")
                .arg(if reboot {
                    "vm-send-reboot"
                } else {
                    "vm-send-halt"
                })
                .env("VX_VM", "1")
                .gid(65534)
                .uid(65534)
                .status()?;
            if !result.success() {
                return Err("power request failed".into());
            }
            println!("VX_POWER_ACK_{}", if reboot { "REBOOT" } else { "HALT" });
            return Ok(());
        }
        Some(mode @ ("vm-send-reboot" | "vm-send-halt")) => {
            if !vm_disk::fixture() {
                return Err("VM required".into());
            }
            net_lab::appliance::power(mode == "vm-send-reboot")?;
            return Ok(());
        }
        Some("ab-install") => {
            update::ab::install()?;
            return Ok(());
        }
        Some("ab-commit") => {
            update::ab::commit()?;
            return Ok(());
        }
        Some("ota-supervisor") => {
            update::appliance_launch()?;
            return Ok(());
        }
        Some("ota-preflight") if vm_disk::appliance() => {
            update::preflight(std::path::Path::new(
                args.get(2).ok_or("missing probe directory")?,
            ))?;
            return Ok(());
        }
        Some("vm-launch") => {
            update::launch()?;
            return Ok(());
        }
        Some("vm-grow") => {
            vm_disk::grow()?;
            return Ok(());
        }
        Some("vm-maintenance")
            if vm_disk::fixture()
                && args.len() == 4
                && args[3] == "CONFIRM"
                && std::path::Path::new("/etc/vx-recovery").is_file() =>
        {
            maintenance::maintenance(std::path::Path::new("/etc/verizonx"), &args[2])?;
            println!("VX_MAINTENANCE_OK");
            return Ok(());
        }
        Some("vm-queues") => {
            queues::print_rules()?;
            return Ok(());
        }
        Some(mode @ ("vm-dns" | "vm-rules")) => {
            access::render(mode == "vm-dns")?;
            return Ok(());
        }
        Some("vm-vlans") => {
            print!("{}", vlans::staged().map_err(|_| "invalid VLAN profile")?);
            return Ok(());
        }
        Some("vm-radio") => {
            print!(
                "{}",
                expansion::render_radio(args.get(2).ok_or("missing role")?)
                    .map_err(|_| "invalid radio configuration")?
            );
            return Ok(());
        }
        Some("vm-fabric") => {
            println!(
                "{}",
                expansion::boot_profile().map_err(|_| "bad VM fabric")?
            );
            return Ok(());
        }
        Some("vm-profile") => {
            let (wan, lan, (first, minutes, size, prefix, manager)) = setup::activation()?;
            let edge = controls::edge(std::path::Path::new(
                "/etc/verizonx/.verizonx-v2-lab/dhcp.conf",
            ))
            .map_err(|_| "invalid edge configuration")?;
            println!(
                "{wan} {lan} {first} {minutes} {size} {prefix} {manager} {}",
                edge.args(size)
            );
            return Ok(());
        }
        Some(mode @ ("vm-pricing" | "vm-pricing-reboot" | "vm-meter")) => {
            if !vm_disk::fixture() {
                return Err("VM required".into());
            }
            let values = net_lab::appliance::read_meter()?;
            println!("VX_COUNTERS_{}_{}", values.len(), values[0]);
            if mode == "vm-meter" {
                return Ok(());
            }
            let mut db = Connection::open("/etc/verizonx/pricing-test.sqlite")?;
            ledger::initialize(&mut db, 0).map_err(|_| "migration failed")?;
            let reboot = mode == "vm-pricing-reboot";
            pricing::qualify(&mut db, reboot);
            println!("VX_PRICING_OK_{}", u8::from(reboot));
            return Ok(());
        }
        Some(mode @ ("vm-business" | "vm-business-reboot")) => {
            if !vm_disk::fixture() {
                return Err("VM required".into());
            }
            let mut db = Connection::open("/etc/verizonx/business-test.sqlite")?;
            ledger::initialize(&mut db, 1).map_err(|_| "migration failed")?;
            let reboot = mode == "vm-business-reboot";
            business::qualify(&mut db, reboot);
            let interfaces = insights::interfaces();
            for port in ["vxwan0", "vxlan0"] {
                assert!(
                    interfaces
                        .as_array()
                        .unwrap()
                        .iter()
                        .any(|row| row["name"] == port && row["rx"].as_u64().unwrap() > 0)
                );
            }
            println!("VX_INSIGHTS_OK");
            println!("VX_BUSINESS_OK_{}", u8::from(reboot));
            return Ok(());
        }
        Some(mode @ ("vm-customers" | "vm-customer-reboot")) => {
            if !vm_disk::fixture() {
                return Err("VM required".into());
            }
            let mut db = Connection::open("/etc/verizonx/customer-test.sqlite")?;
            ledger::initialize(&mut db, 19).map_err(|_| "migration failed")?;
            let reboot = mode == "vm-customer-reboot";
            customers::qualify(&mut db, reboot);
            println!("VX_CUSTOMERS_OK_{}", u8::from(reboot));
            return Ok(());
        }
        Some(mode @ ("vm-load" | "vm-cut" | "vm-recover-sale")) => {
            return vm_probe::stress(mode).await;
        }
        Some("vm-serial-test") => return vm_probe::run(),
        _ => {}
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    if args.get(1).is_some_and(|x| x == "vm-policy") {
        net_lab::appliance::serve()?;
        return Ok(());
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    if args
        .get(1)
        .is_some_and(|x| x == "vm-origin" || x == "vm-backup-origin")
        && std::path::Path::new("/etc/vx-guest").exists()
    {
        let target = if args[1] == "vm-origin" {
            "198.51.100.2:80"
        } else {
            "203.0.113.2:80"
        };
        let listener = tokio::net::TcpListener::bind(target).await?;
        axum::serve(
            listener,
            Router::new()
                .route("/", get(|| async { "VX_TEST_ORIGIN" }))
                .route("/vx-speed", get(|| async { vec![88u8; 1048576] })),
        )
        .await?;
        return Ok(());
    }
    if args.len() > 1 {
        if args.len() != 4 || args[1] != "restore" {
            return Err(
                "Usage: restore FILE SHA256 with VX_DATA_HOME set to an empty parent".into(),
            );
        }
        let dest = std::env::var_os("VX_DATA_HOME").ok_or("Set a fresh VX_DATA_HOME")?;
        controls::restore(dest.into(), args[2].clone().into(), &args[3])
            .map_err(|_| "Restore refused: check hash, snapshot and unused destination")?;
        println!("Verified snapshot restored to new data home.");
        return Ok(());
    }
    let port = std::env::var("VX_PORT")
        .unwrap_or_else(|_| "8788".into())
        .parse::<u16>()?;
    let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, port)).await?;
    let base = std::env::var_os("VX_DATA_HOME")
        .or_else(|| std::env::var_os("HOME"))
        .or_else(|| std::env::var_os("LOCALAPPDATA"))
        .ok_or("Set VX_DATA_HOME")?;
    let a = App::open(PathBuf::from(base).join(".verizonx-v2-lab"))?;
    if ["VX_COIN_TTY", "VX_BENCH_TTY", "VX_MANAGED_TTY"]
        .iter()
        .filter(|k| std::env::var_os(k).is_some())
        .count()
        > 1
    {
        return Err("Choose only one reader mode".into());
    }
    let timing = a
        .run(|s, _| {
            let p = controls::policy(&s.db)?;
            Ok((p.debounce, p.quiet))
        })
        .await
        .map_err(|_| "Invalid reader settings")?;
    a.reader.lock().unwrap().timing = timing;
    reader::start(a.clone());
    #[cfg(feature = "net-lab")]
    if std::env::var("VX_NET_LAB").as_deref() == Ok("1") {
        net_lab::start(a.clone()).await?;
    }
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    if vm_disk::appliance() || std::env::var("VX_VM").as_deref() == Ok("1") {
        net_lab::appliance::start(a.clone()).await?;
    }
    #[cfg(all(feature = "net-lab", target_os = "linux"))]
    if std::env::var("VX_HWSIM").as_deref() == Ok("1") {
        net_lab::radio_fixture(a.clone()).await?;
    }
    let periodic = a.clone();
    let job = tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            if periodic
                .run(|s, n| {
                    controls::tick(&mut s.db, n)?;
                    snapshots::tick(s, n)?;
                    calendar::tick(s, n)?;
                    slot_policy::retain(&mut s.db, n)?;
                    if s.traffic
                        .as_ref()
                        .is_none_or(|(at, _)| n - *at >= 300000 || n < *at)
                    {
                        let current = insights::interfaces();
                        if let Some((at, prev)) = s.traffic.replace((n, current.clone()))
                            && insights::sample(&mut s.db, at, n, &prev, &current).is_err()
                        {
                            eprintln!("Could not save interface counters");
                        }
                    }
                    Ok(())
                })
                .await
                .is_err()
            {
                eprintln!("Session checkpoint failed");
            }
        }
    });
    println!(
        "VerizonX lab: http://{}/admin/ (simulation only)",
        listener.local_addr()?
    );
    let trigger = a.clone();
    axum::serve(listener, router(a.clone()))
        .with_graceful_shutdown(async move {
            let _ = tokio::signal::ctrl_c().await;
            let _ = trigger
                .run(|s, _| {
                    s.db.execute("DELETE FROM logins", [])?;
                    Ok(())
                })
                .await;
            trigger.updates.send_replace(());
        })
        .await?;
    job.abort();
    a.run(|s, n| ledger::checkpoint(&s.db, n))
        .await
        .map_err(|_| "Checkpoint failed")?;
    Ok(())
}
