//! Serial qualification for throwaway QEMU disks. No real reader or customer DB.
use super::*;
use ledger::{Action, Command};
use std::{io::Write, os::fd::FromRawFd, thread::sleep};

pub fn run() -> std::result::Result<(), Box<dyn std::error::Error>> {
    if !vm_disk::fixture() {
        return Err("not a VM fixture".into());
    }
    let pair = || -> std::io::Result<(fs::File, fs::File, PathBuf)> {
        let (mut master, mut slave) = (-1, -1);
        // SAFETY: distinct writable descriptors and no optional attributes or name buffer.
        if unsafe {
            libc::openpty(
                &mut master,
                &mut slave,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
            )
        } != 0
        {
            return Err(std::io::Error::last_os_error());
        }
        let path = fs::read_link(format!("/proc/self/fd/{slave}"))?;
        // SAFETY: openpty returned fresh descriptors, transferred exactly once.
        let (tx, rx) = unsafe { (fs::File::from_raw_fd(master), fs::File::from_raw_fd(slave)) };
        Ok((tx, rx, path))
    };
    let (tx, rx, path) = pair()?;
    let dir = PathBuf::from(format!("/tmp/vx-{}", random_id()));
    fs::create_dir(&dir)?;
    let root = dir.join(".verizonx-v2-lab");
    let a = App::open(root.clone())?;
    let now = || a.epoch + a.start.elapsed().as_millis() as i64;
    a.store
        .lock()
        .unwrap()
        .db
        .execute_batch("INSERT INTO customers(id,checkpoint) VALUES ('a',0),('b',0);")?;
    a.reader.lock().unwrap().timing = (55, 320);
    // Give the fixture a stable device name even if devpts reassigns the number.
    let link = dir.join("reader");
    std::os::unix::fs::symlink(&path, &link)?;
    reader::start_path(a.clone(), link.clone().into_os_string(), true);
    let wait = |f: fn(&reader::Reading) -> bool| {
        for _ in 0..250 {
            if f(&a.reader.lock().unwrap()) {
                return Ok(());
            }
            sleep(Duration::from_millis(20));
        }
        Err("serial probe timed out")
    };
    wait(|r| r.online)?;
    fs::remove_file(&link)?;
    drop(tx);
    drop(rx);
    wait(|r| !r.online)?;
    let (mut tx, _rx, new_path) = pair()?;
    std::os::unix::fs::symlink(new_path, &link)?;
    wait(|r| r.online && r.connections == 2)?;
    println!("VX_HOTPLUG_OK");
    let mut pulse = |count| -> std::io::Result<()> {
        for _ in 0..count {
            tx.write_all(&[0])?;
            sleep(Duration::from_millis(110));
        }
        Ok(())
    };
    pulse(1)?;
    wait(|r| r.discarded == 1)?;
    let cmd = |id, action| {
        ledger::apply(
            &mut a.store.lock().unwrap().db,
            id,
            Command {
                action,
                request: random_id(),
            },
            now(),
        )
    };
    let lease = cmd("a", Action::Reserve).map_err(|_| "reserve")?["lease"]
        .as_str()
        .ok_or("lease")?
        .to_string();
    if cmd("b", Action::Reserve) != Err(Error::Busy) {
        return Err("lease isolation".into());
    }
    sleep(Duration::from_millis(80));
    pulse(2)?;
    wait(|r| r.discarded == 2)?;
    pulse(5)?;
    wait(|r| r.credited == 1 && r.last_count == 5)?;
    let receipt = cmd("a", Action::Finish { lease }).map_err(|_| "finish")?;
    let mut store = a.store.lock().unwrap();
    if receipt["seconds"] != 3600
        || ledger::view(&store.db, "b", now()).map_err(|_| "second customer")?["credit_cents"] != 0
        || store
            .db
            .query_row("SELECT count(*) FROM receipts WHERE cents=500", [], |r| {
                r.get::<_, i64>(0)
            })?
            != 1
    {
        return Err("wrong settlement".into());
    }
    // Scratch database only: non-authenticating owner and expiring test session.
    store
        .db
        .execute("INSERT INTO owner VALUES(1,'fixture',?1)", [random_id()])?;
    store.db.execute(
        "INSERT INTO logins(digest,expires) VALUES(?1,?2)",
        rusqlite::params![random_id(), now() + 60000],
    )?;
    snapshots::schedule(&store, now() - 3600001, 1).map_err(|_| "schedule")?;
    snapshots::tick(&mut store, now()).map_err(|_| "scheduled backup")?;
    if snapshots::read(&store)
        .map_err(|_| "schedule metadata")?
        .copies
        .len()
        != 1
    {
        return Err("schedule did not run".into());
    }
    println!("VX_SCHEDULE_OK");
    let copy = controls::backup(&mut store, now()).map_err(|_| "backup failed")?;
    drop(store);
    let target = dir.join("restore");
    fs::create_dir(&target)?;
    let snap = root.join("backups").join(copy["file"].as_str().unwrap());
    let check = Connection::open(&snap)?;
    if check.query_row("SELECT count(*) FROM logins", [], |r| r.get::<_, i64>(0))? != 0 {
        return Err("backup contains sessions".into());
    }
    drop(check);
    if controls::restore(target.clone(), snap.clone(), "bad").is_ok() {
        return Err("invalid checksum accepted".into());
    }
    controls::restore(target.clone(), snap, copy["sha"].as_str().unwrap())
        .map_err(|_| "restore failed")?;
    let reopened = App::open(target.join(".verizonx-v2-lab"))?;
    if maintenance::maintenance(&target, "factory-reset").is_ok() {
        return Err("reset live data".into());
    }
    drop(reopened);
    maintenance::maintenance(&target, "factory-reset")?;
    let fresh = App::open(target.join(".verizonx-v2-lab"))?;
    if fresh
        .store
        .lock()
        .unwrap()
        .db
        .query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))?
        != 0
    {
        return Err("dirty reset".into());
    }
    drop(fresh);
    maintenance::maintenance(&target, "recover")?;
    let recovered = App::open(target.join(".verizonx-v2-lab"))?;
    if recovered.store.lock().unwrap().db.query_row(
        "SELECT count(*) FROM receipts WHERE cents=500",
        [],
        |r| r.get::<_, i64>(0),
    )? != 1
    {
        return Err("receipt missing".into());
    }
    let balance: i64 = recovered.store.lock().unwrap().db.query_row(
        "SELECT remaining FROM customers WHERE id='a'",
        [],
        |r| r.get(0),
    )?;
    if !(3500000..=3600000).contains(&balance) {
        return Err("balance not recovered".into());
    }
    println!("VX_BACKUP_RESET_RECOVERY_OK");
    let shared = Arc::new(std::sync::Mutex::new(Connection::open_in_memory()?));
    ledger::initialize(&mut shared.lock().unwrap(), 0).map_err(|_| "race init")?;
    let barrier = Arc::new(std::sync::Barrier::new(16));
    let workers: Vec<_> = (0..16)
        .map(|i| {
            let db = shared.clone();
            let start = barrier.clone();
            std::thread::spawn(move || {
                let id = format!("client-{i}");
                db.lock()
                    .unwrap()
                    .execute("INSERT INTO customers(id,checkpoint) VALUES(?1,0)", [&id])
                    .unwrap();
                start.wait();
                ledger::apply(
                    &mut db.lock().unwrap(),
                    &id,
                    Command {
                        action: Action::Reserve,
                        request: random_id(),
                    },
                    1,
                )
            })
        })
        .collect();
    let mut wins = 0;
    for w in workers {
        match w.join().unwrap() {
            Ok(_) => wins += 1,
            Err(Error::Busy) => (),
            _ => return Err("unexpected race result".into()),
        }
    }
    if wins != 1 {
        return Err("multiple reservations".into());
    }
    println!("VX_RACE_16_OK");
    update::exercise()?;
    println!("VX_SERIAL_5P_500C_3600S_OK");
    Ok(())
}

pub async fn stress(mode: &str) -> std::result::Result<(), Box<dyn std::error::Error>> {
    if !vm_disk::fixture() {
        return Err("fixture only".into());
    }
    if mode == "vm-load" {
        let app = App::open(PathBuf::from(format!(
            "/tmp/vx-load-{}/.verizonx-v2-lab",
            random_id()
        )))?;
        app.store
            .lock()
            .unwrap()
            .db
            .execute("INSERT INTO owner VALUES(1,'fixture','disabled')", [])?;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        let addr = listener.local_addr()?;
        let service = tokio::spawn(async move { axum::serve(listener, router(app)).await });
        let count=tokio::task::spawn_blocking(move|| -> std::io::Result<usize>{
            use std::{io::Read,net::TcpStream,collections::HashSet};
            let mut cookies=HashSet::new();
            for round in 0..3 {
                let mut streams=Vec::new();
                for i in 0..112 {
                    let mut s=TcpStream::connect_timeout(&addr,Duration::from_secs(8))?;
                    s.set_read_timeout(Some(Duration::from_secs(60)))?;
                    let (method,cookie)=if round==0 {("POST",String::new())} else {("GET",format!("Cookie: {}\r\n",cookies.iter().nth(i).unwrap()))};
                    write!(s,"{method} /api/v2/customer HTTP/1.1\r\nHost: {addr}\r\nX-VX2: local\r\n{cookie}Connection: close\r\nContent-Length: 0\r\n")?;
                    streams.push(s);
                }
                for s in &mut streams {s.write_all(b"\r\n")?;}
                let mut clients=HashSet::new();
                for mut s in streams {
                    let mut response=String::new();
                    s.read_to_string(&mut response)?;
                    if !response.starts_with("HTTP/1.1 2"){return Err(std::io::Error::other("HTTP failure"))}
                    if round==0 {
                        let cookie=response.lines().find_map(|l|l.strip_prefix("set-cookie: ")).expect("cookie");
                        cookies.insert(cookie.split(';').next().unwrap().to_owned());
                    }else{
                        let body=response.split_once("\r\n\r\n").unwrap().1;
                        let v:Value=serde_json::from_str(body)?;
                        clients.insert(v["client"].as_i64().unwrap());
                    }
                }
                assert_eq!(cookies.len(),112);
                if round>0 {assert_eq!(clients.len(),112);}
            }
            Ok(cookies.len())
        }).await??;
        service.abort();
        println!("VX_HTTP_{count}_OK");
        return Ok(());
    }
    let mut db = Connection::open("/etc/verizonx/crash-fixture.sqlite")?;
    ledger::initialize(&mut db, 1000).map_err(|_| "init")?;
    let cmd = |action| Command {
        action,
        request: random_id(),
    };
    if mode == "vm-cut" {
        db.execute_batch(
            "PRAGMA cache_size=2; INSERT INTO customers(id,checkpoint) VALUES('probe',1000);",
        )?;
        let lease = ledger::apply(&mut db, "probe", cmd(Action::Reserve), 1001).unwrap()["lease"]
            .as_str()
            .unwrap()
            .to_owned();
        ledger::accept(
            &mut db,
            ledger::Burst {
                event: random_id(),
                lease: lease.clone(),
                pulses: 5,
            },
            1002,
            "simulator",
        )
        .unwrap();
        ledger::apply_checked(
            &mut db,
            "probe",
            cmd(Action::Finish { lease }),
            1003,
            || {
                println!("VX_SALE_BEFORE_COMMIT");
                std::io::stdout().flush().unwrap();
                sleep(Duration::from_secs(60));
                std::process::exit(2);
            },
        )
        .unwrap();
    } else {
        let n = |db: &Connection, q: &str| db.query_row(q, [], |r| r.get::<_, i64>(0)).unwrap();
        assert_eq!(n(&db, "SELECT count(*) FROM receipts"), 0);
        assert_eq!(
            n(&db, "SELECT remaining FROM customers WHERE id='probe'"),
            0
        );
        assert_eq!(
            n(&db, "SELECT sum(cents) FROM batches WHERE spent_on IS NULL"),
            500
        );
        let lease = ledger::apply(&mut db, "probe", cmd(Action::Reserve), 1100).unwrap()["lease"]
            .as_str()
            .unwrap()
            .to_owned();
        let request = random_id();
        for _ in 0..2 {
            let res = ledger::apply(
                &mut db,
                "probe",
                Command {
                    action: Action::Finish {
                        lease: lease.clone(),
                    },
                    request: request.clone(),
                },
                1101,
            )
            .unwrap();
            assert_eq!(res["cents"], 500);
        }
        assert_eq!(n(&db, "SELECT count(*) FROM receipts"), 1);
        assert_eq!(
            n(&db, "SELECT remaining FROM customers WHERE id='probe'"),
            3600000
        );
        println!("VX_SALE_RECOVERY_OK");
    }
    Ok(())
}
