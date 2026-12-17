use super::*;
use serde::{Deserialize, Serialize};
const DAY: i64 = 86400000;
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Default)]
#[serde(rename_all = "lowercase")]
enum Task {
    #[default]
    Disabled,
    Verify,
    Backup,
    Reboot,
}
#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Calendar {
    version: u32,
    days: u8,
    minute: u16,
    task: Task,
    offset: i64,
    last: Option<i64>,
    #[serde(default)]
    outage: Option<Window>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RequestPlan {
    version: u32,
    days: u8,
    minute: u16,
    task: Task,
    clock: Option<i64>,
    #[serde(default)]
    ntp: bool,
    confirm: String,
    #[serde(default)]
    outage: Option<Window>,
}
#[derive(Serialize, Deserialize, Clone, Copy)]
#[serde(deny_unknown_fields)]
struct Window {
    days: u8,
    start: u16,
    duration: u16,
}
impl Window {
    fn valid(self) -> bool {
        (1..=127).contains(&self.days) && self.start < 1440 && (1..=1440).contains(&self.duration)
    }
    fn contains(self, dow: u8, minute: u16) -> bool {
        let day = if minute < self.start {
            (dow + 6) % 7
        } else {
            dow
        };
        self.days & (1 << day) != 0 && (minute + 1440 - self.start) % 1440 < self.duration
    }
}
fn date(n: i64, offset: i64) -> (i64, u8, u16) {
    let local = n + offset + 28800000;
    let day = local.div_euclid(DAY);
    (
        day,
        (day + 3).rem_euclid(7) as u8,
        (local.rem_euclid(DAY) / 60000) as u16,
    )
}
fn write(store: &Store, c: &Calendar) -> Result<()> {
    snapshots::atomic(
        &store.proof.with_file_name("calendar.json"),
        &serde_json::to_vec(c).map_err(|_| Error::Internal)?,
    )
    .map_err(|_| Error::Internal)
}
pub fn read(s: &Store) -> Result<Calendar> {
    match fs::read(s.proof.with_file_name("calendar.json")) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Calendar::default()),
        Ok(data) => {
            let c: Calendar = serde_json::from_slice(&data).map_err(|_| Error::Invalid)?;
            if c.outage.is_some_and(|w| !w.valid())
                || !(-DAY..=DAY).contains(&c.offset)
                || c.days > 127
                || c.minute >= 1440
            {
                return Err(Error::Invalid);
            }
            Ok(c)
        }
        Err(_) => Err(Error::Internal),
    }
}
fn configure(s: &Store, n: i64, plan: RequestPlan) -> Result<Calendar> {
    let old = read(s)?;
    if plan.version != old.version {
        return Err(Error::Conflict);
    }
    if plan.outage.is_some_and(|w| !w.valid())
        || plan.minute >= 1440
        || plan.days > 127
        || (plan.days == 0 && plan.task != Task::Disabled)
        || (plan.task == Task::Reboot && (!power::available() || plan.confirm != "REBOOT"))
    {
        return Err(Error::Invalid);
    }
    let offset = match plan.clock {
        None => old.offset,
        Some(0) => 0,
        Some(time) if time.abs_diff(n) <= DAY as u64 => time - n,
        _ => return Err(Error::Invalid),
    };
    let c = Calendar {
        version: old.version.checked_add(1).ok_or(Error::Invalid)?,
        days: plan.days,
        minute: plan.minute,
        task: plan.task,
        offset,
        outage: plan.outage,
        last: old.last,
    };
    write(s, &c)?;
    shop::log(
        &s.db,
        n,
        "Owner",
        "Updated maintenance calendar and scheduler clock",
        None,
    )?;
    Ok(c)
}
// Only the VM's own relay can supply time. Keep scheduler offsets separate from billing.
fn ntp_difference(field: &[u8], reference: i64) -> Result<i64> {
    let value = u64::from_be_bytes(field.try_into().map_err(|_| Error::Invalid)?);
    if value == 0 {
        return Err(Error::Invalid);
    }
    let seconds = (value >> 32) as u32;
    let base = (reference.div_euclid(1000) + 2208988800) as u32;
    let delta = seconds.wrapping_sub(base) as i32;
    Ok(
        i64::from(delta) * 1000 + (((value & 0xffff_ffff) * 1000) >> 32) as i64
            - reference.rem_euclid(1000),
    )
}
fn correction(data: &[u8], stamp: &[u8], start: i64, elapsed: i64) -> Result<i64> {
    if data.len() != 48
        || data[0] >> 6 == 3
        || !matches!(data[0] & 63, 28 | 36)
        || !(1..=15).contains(&data[1])
        || &data[24..32] != stamp
    {
        return Err(Error::Invalid);
    }
    let rx = ntp_difference(&data[32..40], start)?;
    let tx = ntp_difference(&data[40..48], start)?;
    let offset = (rx + tx - elapsed) / 2;
    if tx < rx || !(-1..=1000).contains(&(elapsed - (tx - rx))) || offset.abs() > 3600000 {
        return Err(Error::Invalid);
    }
    Ok(offset)
}
async fn relay(app: &App) -> Result<i64> {
    let socket = tokio::net::UdpSocket::bind(("127.0.0.1", 0))
        .await
        .map_err(|_| Error::Invalid)?;
    let port = if std::env::var("VX_SETUP_DEMO").as_deref() == Ok("1") && !power::available() {
        31123
    } else {
        123
    };
    socket
        .connect(("127.0.0.1", port))
        .await
        .map_err(|_| Error::Invalid)?;
    let mut request = [0u8; 48];
    request[0] = 0x23;
    let start = app.epoch + app.start.elapsed().as_millis() as i64;
    request[40..44].copy_from_slice(&((start / 1000 + 2208988800) as u32).to_be_bytes());
    OsRng.fill_bytes(&mut request[44..48]);
    socket.send(&request).await.map_err(|_| Error::Invalid)?;
    let mut data = [0; 49];
    let count = tokio::time::timeout(std::time::Duration::from_secs(2), socket.recv(&mut data))
        .await
        .map_err(|_| Error::Invalid)?
        .map_err(|_| Error::Invalid)?;
    let elapsed = app.epoch + app.start.elapsed().as_millis() as i64 - start;
    correction(&data[..count], &request[40..], start, elapsed)
}
#[test]
fn local_ntp_validates_origin_era_and_bounds() {
    let mut data = [0u8; 48];
    data[0] = 36;
    data[1] = 2;
    data[24] = 9;
    let stamp = data[24..32].to_vec();
    let now = 2208988800000i64;
    for pos in [32, 40] {
        data[pos..pos + 4].copy_from_slice(&((now / 1000 + 2208988800 + 30) as u32).to_be_bytes())
    }
    assert_eq!(correction(&data, &stamp, now, 20).unwrap(), 29990);
    assert!(correction(&data, &stamp, now, 1001).is_err());
    assert!(correction(&data, &stamp, now - 4000000, 20).is_err());
    assert!(correction(&data, &[0; 8], now, 20).is_err());
    assert!(correction(&data[..47], &stamp, now, 20).is_err());
    data[0] |= 0xc0;
    assert!(correction(&data, &stamp, now, 20).is_err());
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ApplyClock {
    version: u32,
    confirm: String,
}
pub async fn apply_clock(
    State(app): State<App>,
    h: HeaderMap,
    Json(request): Json<ApplyClock>,
) -> Result<Json<Value>> {
    let owner = auth::identity(&h, ADMIN_COOKIE)?;
    app.run(move |s,n|{
        auth::authorized(&s.db,&owner,n)?;
        if request.confirm!="SYNC" || !power::available(){return Err(Error::Invalid)}
        let c=read(s)?;
        if request.version!=c.version{return Err(Error::Conflict)}
        if c.offset.unsigned_abs()>300000 || c.task==Task::Reboot{return Err(Error::Invalid)}
        let busy:bool=s.db.query_row("SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL) OR EXISTS(SELECT 1 FROM customers WHERE remaining>0) OR EXISTS(SELECT 1 FROM stopping) OR EXISTS(SELECT 1 FROM vouchers WHERE used IS NULL)",[],|r|r.get(0))?;
        if busy || s.pending.is_some(){return Err(Error::Busy)}
        let target=n+c.offset;
        #[cfg(all(feature="vm-router",target_os="linux"))]
        net_lab::appliance::send_clock(target).map_err(|_|Error::Invalid)?;
        shop::log(&s.db,n,"Owner","Applied maintenance time to guest clock; monotonic billing unchanged",None)?;
        Ok(Json(json!({"guest_clock":target})))
    }).await
}
pub async fn save(
    State(app): State<App>,
    h: HeaderMap,
    Json(mut plan): Json<RequestPlan>,
) -> Result<Json<Calendar>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let offset = if plan.ntp {
        let owner = key.clone();
        app.run(move |s, n| auth::authorized(&s.db, &owner, n))
            .await?;
        if plan.clock.is_some() || plan.task == Task::Reboot {
            return Err(Error::Invalid);
        }
        Some(relay(&app).await?)
    } else {
        None
    };
    let c = app
        .run(move |s, n| {
            if let Some(delta) = offset {
                plan.clock = Some(n + delta)
            }
            auth::authorized(&s.db, &key, n)?;
            configure(s, n, plan)
        })
        .await?;
    app.updates.send_replace(());
    Ok(Json(c))
}
pub fn tick(s: &mut Store, n: i64) -> Result<()> {
    let mut c = read(s)?;
    let (day, dow, minute) = date(n, c.offset);
    if c.outage.is_some_and(|w| w.contains(dow, minute)) && network::held(&s.db)? {
        let tx = s.db.transaction()?;
        let count=tx.execute("UPDATE customers SET paused=1,revision=revision+1,checkpoint=?1 WHERE paused=0 AND remaining>0",[n])?;
        if count > 0 {
            shop::log(
                &tx,
                n,
                "Scheduler",
                &format!("Outage window: paused {count} sessions for manual resume"),
                None,
            )?;
        }
        tx.commit()?;
    }
    if c.task == Task::Disabled
        || c.days & (1 << dow) == 0
        || c.minute != minute
        || c.last.is_some_and(|last| last >= day)
    {
        return Ok(());
    }
    // Persist the execution fence before any side effect, especially a reboot.
    c.last = Some(day);
    write(s, &c)?;
    let result = match c.task {
        Task::Disabled => return Ok(()),
        Task::Verify => controls::verify(&s.db),
        Task::Backup => snapshots::calendar_copy(s, n),
        Task::Reboot => reboot(s, n),
    };
    let detail = match result {
        Ok(()) => "Maintenance window completed",
        Err(Error::Busy) => "Maintenance skipped: device busy",
        Err(_) => "Maintenance failed",
    };
    shop::log(&s.db, n, "Scheduler", detail, None)
}
pub(crate) fn reboot(s: &mut Store, n: i64) -> Result<()> {
    if !power::available() {
        return Err(Error::Invalid);
    }
    let busy:bool=s.db.query_row("SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL) OR EXISTS(SELECT 1 FROM customers WHERE remaining>0 AND paused=0) OR EXISTS(SELECT 1 FROM stopping)",[],|r|r.get(0))?;
    let home = s
        .proof
        .parent()
        .and_then(|d| d.parent())
        .ok_or(Error::Invalid)?;
    if busy
        || s.pending.is_some()
        || ["pending.vxu", "pending.vxf", "pending-restore"]
            .iter()
            .any(|f| home.join(f).try_exists().unwrap_or(true))
    {
        return Err(Error::Busy);
    }
    s.db.execute("INSERT INTO stopping VALUES(1)", [])?;
    if !power::dispatch(true) {
        s.db.execute("DELETE FROM stopping", [])?;
        return Err(Error::Internal);
    }
    shop::log(&s.db, n, "Scheduler", "Idle VM reboot accepted", None)
}
#[test]
fn scheduler_clock_is_independent_and_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("lab")).unwrap();
    let mut s = app.store.lock().unwrap();
    let plan = || RequestPlan {
        version: 0,
        days: 1 << 3,
        minute: 481,
        task: Task::Verify,
        ntp: false,
        clock: Some(60001),
        outage: None,
        confirm: String::new(),
    };
    let before = app.epoch;
    configure(&s, 1, plan()).unwrap();
    assert!(matches!(configure(&s, 1, plan()), Err(Error::Conflict)));
    tick(&mut s, 1).unwrap();
    tick(&mut s, 5000).unwrap();
    assert_eq!(app.epoch, before);
    assert_eq!(read(&s).unwrap().last, Some(0));
    assert_eq!(
        s.db.query_row(
            "SELECT count(*) FROM audit WHERE actor='Scheduler'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
    assert!(
        configure(
            &s,
            1,
            RequestPlan {
                version: 1,
                clock: Some(i64::MIN),
                ..plan()
            }
        )
        .is_err()
    );
    assert!(
        configure(
            &s,
            1,
            RequestPlan {
                version: 1,
                task: Task::Reboot,
                ..plan()
            }
        )
        .is_err()
    );
}

#[test]
fn outage_window_spans_midnight_and_never_unpauses() {
    let w = Window {
        days: 64,
        start: 1430,
        duration: 30,
    };
    assert!(w.contains(6, 1430) && w.contains(0, 19));
    assert!(!w.contains(0, 20) && !w.contains(5, 1430));
    assert!(!Window { duration: 0, ..w }.valid());
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("lab")).unwrap();
    let mut s = app.store.lock().unwrap();
    s.db.execute_batch("INSERT INTO customers(id,remaining,checkpoint) VALUES('a',60000,1);")
        .unwrap();
    write(
        &s,
        &Calendar {
            outage: Some(Window {
                days: 8,
                start: 480,
                duration: 60,
            }),
            ..Default::default()
        },
    )
    .unwrap();
    tick(&mut s, 2).unwrap();
    network::set_hold(&mut s.db, true, 3).unwrap();
    tick(&mut s, 4).unwrap();
    tick(&mut s, 5).unwrap();
    network::set_hold(&mut s.db, false, 6).unwrap();
    let v = ledger::view(&s.db, "a", 7).unwrap();
    assert_eq!(v["paused"], true);
    assert_eq!(v["remaining_ms"], 59998);
    assert_eq!(
        s.db.query_row(
            "SELECT count(*) FROM audit WHERE actor='Scheduler'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
}
