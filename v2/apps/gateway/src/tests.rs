use super::*;
use axum::{body::Body, http::Request};
use ledger::{Action, Action::*, Burst, Command};
use tower::ServiceExt;

fn fixture() -> Connection {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES ('a',0),('b',0);")
        .unwrap();
    db
}
fn cmd(db: &mut Connection, id: &str, action: Action, n: i64) -> Result<Value> {
    ledger::expire(db, n)?;
    ledger::apply(
        db,
        id,
        Command {
            action,
            request: random_id(),
        },
        n,
    )
}
fn reserve(db: &mut Connection, id: &str, n: i64) -> String {
    cmd(db, id, Reserve, n).unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_string()
}
fn coin(db: &mut Connection, lease: &str, event: &str, pulses: i64, n: i64) -> Result<Value> {
    ledger::burst(
        db,
        Burst {
            event: event.into(),
            lease: lease.into(),
            pulses,
        },
        n,
    )
}

#[test]
fn owner_is_exclusive_and_late_input_is_not_reassigned() {
    let mut db = fixture();
    let l = reserve(&mut db, "a", 0);
    assert_eq!(reserve(&mut db, "a", 3000), l);
    assert_eq!(cmd(&mut db, "b", Reserve, 9000), Err(Error::Busy));
    assert_eq!(
        cmd(&mut db, "b", Cancel { lease: l.clone() }, 9999),
        Err(Error::Conflict)
    );
    let next = reserve(&mut db, "b", 15000);
    assert_ne!(l, next);
    assert_eq!(
        coin(&mut db, &l, &random_id(), 1, 15001),
        Err(Error::Conflict)
    );
    assert_eq!(ledger::view(&db, "b", 15002).unwrap()["credit_cents"], 0);
}

#[test]
fn burst_and_finish_replay_once_and_conflict_on_changed_body() {
    let mut db = fixture();
    let lease = reserve(&mut db, "a", 0);
    let evt = random_id();
    coin(&mut db, &lease, &evt, 5, 1).unwrap();
    assert_eq!(coin(&mut db, &lease, &evt, 5, 2).unwrap()["replayed"], true);
    assert_eq!(coin(&mut db, &lease, &evt, 1, 3), Err(Error::Conflict));
    assert_eq!(
        cmd(
            &mut db,
            "b",
            Finish {
                lease: lease.clone()
            },
            4
        ),
        Err(Error::Conflict)
    );
    let request = random_id();
    let done = || Command {
        request: request.clone(),
        action: Finish {
            lease: lease.clone(),
        },
    };
    let r = ledger::apply(&mut db, "a", done(), 10).unwrap();
    assert_eq!(ledger::apply(&mut db, "a", done(), 100).unwrap(), r);
    assert_eq!(
        ledger::apply(
            &mut db,
            "a",
            Command {
                request,
                action: Reserve
            },
            11
        ),
        Err(Error::Conflict)
    );
    assert_eq!(r["seconds"], 3600);
    assert_eq!(ledger::stats(&db, 10).unwrap()["sales"], 1);
    assert_eq!(ledger::view(&db, "a", 10).unwrap()["credit_cents"], 0);
}

#[test]
fn cancel_or_timeout_does_not_move_credit() {
    let mut db = fixture();
    let l = reserve(&mut db, "a", 0);
    coin(&mut db, &l, &random_id(), 1, 10).unwrap();
    cmd(&mut db, "a", Cancel { lease: l }, 20).unwrap();
    let l = reserve(&mut db, "b", 25);
    coin(&mut db, &l, &random_id(), 5, 40).unwrap();
    let lease = reserve(&mut db, "a", 31000);
    let receipt = cmd(&mut db, "a", Finish { lease }, 31001).unwrap();
    assert_eq!(receipt["cents"], 100);
    assert_eq!(ledger::view(&db, "b", 31001).unwrap()["credit_cents"], 500);
}
#[test]
fn repeated_empty_starts_cool_down_only_the_caller() {
    let mut db = fixture();
    for i in 0..3 {
        let lease = reserve(&mut db, "a", i * 1000);
        cmd(&mut db, "a", Cancel { lease }, i * 1000 + 1).unwrap();
    }
    assert_eq!(cmd(&mut db, "a", Reserve, 3000), Err(Error::Limited));
    reserve(&mut db, "b", 3000);
    reserve(&mut db, "a", 63000);
}

#[test]
fn paused_topup_preserves_fractions_and_expiry() {
    let mut db = fixture();
    let lease = reserve(&mut db, "a", 0);
    coin(&mut db, &lease, &random_id(), 1, 1).unwrap();
    cmd(&mut db, "a", Finish { lease }, 2).unwrap();
    cmd(&mut db, "a", Pause { revision: 1 }, 502).unwrap();
    assert_eq!(
        cmd(&mut db, "a", Resume { revision: 1 }, 600),
        Err(Error::Conflict)
    );
    let lease = reserve(&mut db, "a", 3000);
    coin(&mut db, &lease, &random_id(), 1, 3001).unwrap();
    cmd(&mut db, "a", Finish { lease }, 3002).unwrap();
    let v = ledger::view(&db, "a", 5000).unwrap();
    assert_eq!(v["remaining_ms"], 1799500);
    assert_eq!(v["paused"], true);
    cmd(&mut db, "a", Resume { revision: 3 }, 5000).unwrap();
    assert_eq!(ledger::view(&db, "a", 1804500).unwrap()["remaining_ms"], 0);
    assert_eq!(
        cmd(&mut db, "a", Pause { revision: 4 }, 1804500),
        Err(Error::Conflict)
    );
}
#[test]
fn disk_restart_keeps_credit_time_and_receipts_not_leases() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("test.sqlite3");
    let mut db = Connection::open(&file).unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute("INSERT INTO customers(id,checkpoint) VALUES ('a',0)", [])
        .unwrap();
    let lease = reserve(&mut db, "a", 1);
    coin(&mut db, &lease, &random_id(), 10, 2).unwrap();
    cmd(&mut db, "a", Finish { lease }, 3).unwrap();
    let l = reserve(&mut db, "a", 9);
    coin(&mut db, &l, &random_id(), 1, 12).unwrap();
    ledger::checkpoint(&db, 1003).unwrap();
    drop(db);
    let mut db = Connection::open(&file).unwrap();
    ledger::initialize(&mut db, 99000).unwrap();
    let v = ledger::view(&db, "a", 99000).unwrap();
    assert_eq!(v["remaining_ms"], 10799000);
    assert_eq!(v["credit_cents"], 100);
    assert_eq!(v["receipt"]["cents"], 1000);
    assert!(v["lease"].is_null());
}
#[test]
fn failed_settlement_rolls_back_the_entire_sale() {
    let mut db = fixture();
    let lease = reserve(&mut db, "a", 1);
    coin(&mut db, &lease, &random_id(), 1, 2).unwrap();
    db.execute_batch("CREATE TRIGGER fail_grant BEFORE UPDATE OF remaining ON customers BEGIN SELECT RAISE(ABORT,'fixture'); END;").unwrap();
    assert_eq!(cmd(&mut db, "a", Finish { lease }, 5), Err(Error::Internal));
    assert_eq!(ledger::stats(&db, 5).unwrap()["sales"], 0);
    assert_eq!(ledger::view(&db, "a", 5).unwrap()["credit_cents"], 100);
}

#[test]
fn setup_proof_is_single_use_and_failures_are_throttled() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("proof");
    let proof = random_id();
    fs::write(&path, &proof).unwrap();
    let mut db = fixture();
    let creds = |code| auth::Credentials {
        username: "operator".into(),
        password: random_id(),
        challenge: None,
        device: String::new(),
        setup_code: Some(code),
    };
    for _ in 0..5 {
        assert_eq!(
            auth::login(&mut db, &path, creds(random_id()), 0),
            Err(Error::Unauthorized)
        );
    }
    assert_eq!(
        auth::login(&mut db, &path, creds(proof.clone()), 1),
        Err(Error::Limited)
    );
    let token = auth::login(&mut db, &path, creds(proof.clone()), 61000).unwrap();
    assert!(!path.exists());
    assert_eq!(
        auth::login(&mut db, &path, creds(proof), 61001),
        Err(Error::Unauthorized)
    );
    assert!(auth::authorized(&db, &auth::digest(&token), 61001).is_ok());
    assert_eq!(
        auth::authorized(&db, &auth::digest(&token), 61000 + 28800000),
        Err(Error::Unauthorized)
    );
}

#[tokio::test]
async fn protected_routes_reject_anonymous_and_cross_origin_requests() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("lab");
    let api = router(App::open(root.clone()).unwrap());
    assert!(App::open(root).is_err());
    for path in ["/api/v2/events", "/api/v2/status", "/api/v2/customer"] {
        let req = Request::get(path)
            .header("host", "127.0.0.1:8788")
            .body(Body::empty())
            .unwrap();
        assert_eq!(api.clone().oneshot(req).await.unwrap().status(), 401);
    }
    for origin in ["http://localhost:8080", "http://127.0.0.1:8788"] {
        let req = Request::post("/api/v2/lab/pulse")
            .header("host", "127.0.0.1:8788")
            .header("origin", origin)
            .header("x-vx2", "local")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"event":"e","lease":"l","pulses":1}"#))
            .unwrap();
        assert_eq!(
            api.clone().oneshot(req).await.unwrap().status(),
            if origin.contains("localhost") {
                403
            } else {
                401
            }
        );
    }
}

#[test]
fn loss_protects_time_and_pending_money_without_overriding_pause() {
    let mut db = fixture();
    for id in ["a", "b"] {
        let lease = reserve(&mut db, id, 1);
        coin(&mut db, &lease, &random_id(), 1, 2).unwrap();
        cmd(&mut db, id, Finish { lease }, 3).unwrap();
    }
    cmd(&mut db, "b", Pause { revision: 1 }, 203).unwrap();
    let lease = reserve(&mut db, "a", 403);
    let event = random_id();
    coin(&mut db, &lease, &event, 5, 503).unwrap();
    assert!(network::set_hold(&mut db, true, 1003).unwrap());
    assert!(!network::set_hold(&mut db, true, 6003).unwrap());
    ledger::checkpoint(&db, 9003).unwrap();
    assert_eq!(
        coin(&mut db, &lease, &event, 5, 9010).unwrap()["replayed"],
        true
    );
    assert_eq!(
        coin(&mut db, &lease, &random_id(), 5, 9011),
        Err(Error::Outage)
    );
    assert_eq!(cmd(&mut db, "a", Reserve, 9012), Err(Error::Outage));
    let a = ledger::view(&db, "a", 9013).unwrap();
    assert_eq!(a["remaining_ms"], 899000);
    assert!(a["lease"].is_null());
    assert_eq!(a["credit_cents"], 500);
    assert_eq!(ledger::stats(&db, 9014).unwrap()["active"], 0);
    network::set_hold(&mut db, false, 10003).unwrap();
    assert_eq!(
        ledger::view(&db, "a", 11003).unwrap()["remaining_ms"],
        898000
    );
    assert_eq!(
        ledger::view(&db, "b", 11003).unwrap()["remaining_ms"],
        899800
    );
    assert_eq!(ledger::view(&db, "b", 11003).unwrap()["paused"], true);
}

#[test]
fn promotion_is_pinned_and_sales_are_settlement_based() {
    let mut db = fixture();
    let rate = || shop::Edit::Rate {
        terms: Default::default(),
        pulses: 5,
        minutes: 45,
        bonus: 15,
        hours: 1,
        version: 0,
    };
    shop::update(&mut db, 0, rate()).unwrap();
    let lease = reserve(&mut db, "a", 3599999);
    assert_eq!(shop::update(&mut db, 3600000, rate()), Err(Error::Busy));
    coin(&mut db, &lease, &random_id(), 5, 3600001).unwrap();
    assert_eq!(shop::report(&db, 3600002).unwrap()["daily"][0]["cents"], 0);
    assert_eq!(
        cmd(&mut db, "a", Finish { lease }, 3600003).unwrap()["seconds"],
        3600
    );
    assert_eq!(
        shop::report(&db, 3600004).unwrap()["daily"][0]["cents"],
        500
    );
    let lease = reserve(&mut db, "b", 3600005);
    coin(&mut db, &lease, &random_id(), 5, 3600006).unwrap();
    assert_eq!(
        cmd(&mut db, "b", Finish { lease }, 3600007).unwrap()["seconds"],
        2700
    );
}
#[test]
fn voucher_use_is_atomic_replayable_and_not_a_cash_sale() {
    let mut db = fixture();
    let issue = shop::update(
        &mut db,
        0,
        shop::Edit::Issue {
            minutes: 30,
            count: 3,
            days: 1,
        },
    )
    .unwrap();
    let code = issue["codes"][0]["code"].as_str().unwrap();
    let key = random_id();
    let apply_code = |db: &mut Connection| {
        ledger::apply(
            db,
            "a",
            Command {
                request: key.clone(),
                action: Redeem { code: code.into() },
            },
            1,
        )
    };
    assert_eq!(apply_code(&mut db).unwrap()["seconds"], 1800);
    assert!(apply_code(&mut db).is_ok());
    assert_eq!(
        cmd(&mut db, "b", Redeem { code: code.into() }, 2),
        Err(Error::Voucher)
    );
    let report = shop::report(&db, 3).unwrap();
    assert!(!report.to_string().contains(code));
    assert_eq!(report["daily"][0]["uses"], 1);
    assert_eq!(report["daily"][0]["sales"], 0);
    assert_eq!(ledger::view(&db, "a", 1).unwrap()["remaining_ms"], 1800000);
    shop::update(&mut db, 3, shop::Edit::Revoke { id: 2 }).unwrap();
    let use_code = |i: usize| Redeem {
        code: issue["codes"][i]["code"].as_str().unwrap().into(),
    };
    assert_eq!(cmd(&mut db, "b", use_code(1), 4), Err(Error::Voucher));
    assert_eq!(
        cmd(&mut db, "b", use_code(2), 86400000),
        Err(Error::Voucher)
    );
    for n in 1..5 {
        assert_eq!(
            cmd(&mut db, "b", use_code(2), 86400000 + n),
            Err(Error::Voucher)
        );
    }
    assert_eq!(
        cmd(&mut db, "b", use_code(2), 86400006),
        Err(Error::Limited)
    );
}
#[test]
fn operator_actions_require_current_revision() {
    let mut db = fixture();
    let lease = reserve(&mut db, "a", 1);
    coin(&mut db, &lease, &random_id(), 1, 2).unwrap();
    cmd(&mut db, "a", Finish { lease }, 3).unwrap();
    let action = |revision, op: &str| shop::Edit::Session {
        client: 1,
        revision,
        op: op.into(),
        alias: None,
    };
    shop::update(&mut db, 4, action(1, "pause")).unwrap();
    assert_eq!(
        shop::update(&mut db, 5, action(1, "end")),
        Err(Error::Conflict)
    );
    assert_eq!(ledger::view(&db, "a", 500).unwrap()["remaining_ms"], 899999);
    shop::update(&mut db, 501, action(2, "resume")).unwrap();
    shop::update(&mut db, 502, action(3, "end")).unwrap();
    assert_eq!(ledger::view(&db, "a", 503).unwrap()["remaining_ms"], 0);
}

#[test]
fn pauses_idle_recovery_and_limits() {
    let mut db = fixture();
    let mut p = controls::policy(&db).unwrap();
    p.limit = 1;
    p.idle = 30;
    controls::save(&mut db, 0, p).unwrap();
    let lease = reserve(&mut db, "a", 1);
    coin(&mut db, &lease, &random_id(), 1, 2).unwrap();
    cmd(&mut db, "a", Finish { lease }, 3).unwrap();
    cmd(&mut db, "a", Pause { revision: 1 }, 4).unwrap();
    cmd(&mut db, "a", Resume { revision: 2 }, 5).unwrap();
    assert_eq!(
        cmd(&mut db, "a", Pause { revision: 3 }, 6),
        Err(Error::Conflict)
    );
    controls::tick(&mut db, 30005).unwrap();
    let before = ledger::view(&db, "a", 30006).unwrap();
    assert_eq!(before["paused"], true);
    assert_eq!(before["can_pause"], false);
    assert_eq!(
        controls::recover(&mut db, 30006, 1, 2, 4, 0),
        Err(Error::Conflict)
    );
    db.execute("UPDATE customers SET seen=30006 WHERE id='b'", [])
        .unwrap();
    controls::recover(&mut db, 30007, 1, 2, 4, 0).unwrap();
    assert_eq!(ledger::view(&db, "a", 30008).unwrap()["remaining_ms"], 0);
    assert_eq!(
        ledger::view(&db, "b", 30008).unwrap()["remaining_ms"],
        before["remaining_ms"]
    );
    assert_eq!(
        controls::recover(&mut db, 30009, 1, 2, 4, 0),
        Err(Error::Conflict)
    );
}
#[test]
fn invalid_policy_and_stale_settings_fail() {
    let mut db = fixture();
    let mut p = controls::policy(&db).unwrap();
    p.quiet = 0;
    assert_eq!(controls::save(&mut db, 1, p.clone()), Err(Error::Invalid));
    p.quiet = 350;
    controls::save(&mut db, 2, p.clone()).unwrap();
    assert_eq!(controls::save(&mut db, 3, p), Err(Error::Conflict));
}

#[test]
fn independent_stations_never_mix_credit_or_receipts() {
    use stations::Edit::*;
    let mut db = fixture();
    stations::edit(
        &mut db,
        1,
        Create {
            name: "North".into(),
        },
    )
    .unwrap();
    cmd(&mut db, "b", Select { station: 2 }, 2).unwrap();
    let x = reserve(&mut db, "a", 3);
    let y = reserve(&mut db, "b", 3);
    assert_eq!(
        cmd(&mut db, "a", Select { station: 2 }, 4),
        Err(Error::Conflict)
    );
    assert_eq!(coin(&mut db, &y, &random_id(), 5, 4), Err(Error::Conflict));
    let event = random_id();
    let pulse = || Pulse {
        station: 2,
        lease: y.clone(),
        event: event.clone(),
        pulses: 5,
    };
    stations::edit(&mut db, 5, pulse()).unwrap();
    assert_eq!(
        stations::edit(&mut db, 6, pulse()).unwrap()["replayed"],
        true
    );
    coin(&mut db, &x, &random_id(), 1, 7).unwrap();
    cmd(&mut db, "b", Cancel { lease: y.clone() }, 8).unwrap();
    let disable = || Toggle {
        station: 2,
        enabled: false,
    };
    assert_eq!(stations::edit(&mut db, 9, disable()), Err(Error::Conflict));
    assert_eq!(
        cmd(&mut db, "b", Select { station: 1 }, 10),
        Err(Error::Conflict)
    );
    cmd(&mut db, "a", Finish { lease: x }, 10).unwrap();
    cmd(&mut db, "b", Select { station: 1 }, 11).unwrap();
    assert_eq!(ledger::view(&db, "b", 11).unwrap()["credit_cents"], 0);
    cmd(&mut db, "b", Select { station: 2 }, 12).unwrap();
    let z = reserve(&mut db, "b", 13);
    cmd(&mut db, "b", Finish { lease: z }, 14).unwrap();

    stations::edit(&mut db, 16, disable()).unwrap();
    let report = stations::list(&db, true).unwrap();
    assert_eq!(report[0]["cents"], 100);
    assert_eq!(report[1]["cents"], 500);
    assert_eq!(ledger::view(&db, "b", 17).unwrap()["station"], 1);
}

#[tokio::test]
async fn management_snapshot_and_dhcp_require_owner() {
    use axum::body::to_bytes;
    let dir = tempfile::tempdir().unwrap();
    let app = App::open(dir.path().join("unit")).unwrap();
    let token = random_id();
    {
        let store = app.store.lock().unwrap();
        store
            .db
            .execute("INSERT INTO owner VALUES(1,'fixture',?1)", [random_id()])
            .unwrap();
        store
            .db
            .execute(
                "INSERT INTO logins VALUES(?1,?2)",
                rusqlite::params![auth::digest(&token), app.epoch + 60000],
            )
            .unwrap();
    }
    app.store
        .lock()
        .unwrap()
        .db
        .execute_batch("INSERT INTO customers(id,checkpoint) VALUES('owner-test',0)")
        .unwrap();
    let api = router(app);
    let request = |path: &str, body: Option<&str>, owner: bool| {
        let mut req = if body.is_some() {
            Request::post(path)
        } else {
            Request::get(path)
        };
        if owner {
            req = req.header("cookie", format!("{ADMIN_COOKIE}={token}"));
        }
        req.extension(Management)
            .header("host", "10.15.0.1:8788")
            .header("origin", "https://10.15.0.1:8788")
            .header("content-type", "application/json")
            .header("x-vx2", "local")
            .body(Body::from(body.unwrap_or("").to_string()))
            .unwrap()
    };
    let enroll = r#"{"action":"site","name":"Lab"}"#;
    let business = |payload: &str, owner| {
        api.clone()
            .oneshot(request("/api/v2/business", Some(payload), owner))
    };
    assert_eq!(business(enroll, false).await.unwrap().status(), 401);
    let issued = business(enroll, true).await.unwrap();
    assert_eq!(issued.status(), 200);
    let reply: serde_json::Value =
        serde_json::from_slice(&to_bytes(issued.into_body(), 4096).await.unwrap()).unwrap();
    let key = reply["token"].as_str().unwrap();
    let heartbeat = || {
        let mut req = request(
            "/api/v2/fleet",
            Some(r#"{"seq":1,"version":"lab","leases":0,"wan":true}"#),
            false,
        );
        req.headers_mut()
            .insert("authorization", format!("Bearer {key}").parse().unwrap());
        api.clone().oneshot(req)
    };
    assert_eq!(heartbeat().await.unwrap().status(), 401);
    let approve =
        serde_json::json!({"action":"approve","id":1,"fingerprint":&auth::digest(key)[..24]})
            .to_string();
    assert_eq!(business(&approve, false).await.unwrap().status(), 401);
    assert_eq!(business(&approve, true).await.unwrap().status(), 200);
    assert_eq!(heartbeat().await.unwrap().status(), 200);
    assert_eq!(heartbeat().await.unwrap().status(), 401);
    let adjust = r#"{"action":"manage","client":1,"revision":0,"change":{"operation":"adjust","minutes":10},"reason":"repair"}"#;
    for (body, owner, code) in [
        (adjust, false, 401),
        (adjust, true, 200),
        (adjust, true, 409),
        (r#"{"action":"dhcp","first":20,"minutes":15}"#, false, 401),
        (r#"{"action":"dhcp","first":255,"minutes":15}"#, true, 400),
        (r#"{"action":"dhcp","first":20,"minutes":15}"#, true, 200),
        (
            r#"{"action":"dhcp","first":20,"size":40,"minutes":15,"edge":{"portal":21,"ceiling":8,"uplink":null}}"#,
            true,
            400,
        ),
        (
            r#"{"action":"dhcp","first":20,"size":40,"minutes":15,"edge":{"portal":254,"ceiling":8,"uplink":["198.51.100.1","198.51.100.2"]}}"#,
            true,
            200,
        ),
        (
            r#"{"action":"dhcp","first":20,"minutes":15,"edge":{"portal":1,"ceiling":0,"uplink":null}}"#,
            true,
            200,
        ),
    ] {
        assert_eq!(
            api.clone()
                .oneshot(request("/api/v2/controls", Some(body), owner))
                .await
                .unwrap()
                .status(),
            code
        );
    }
    let result = api
        .clone()
        .oneshot(request(
            "/api/v2/controls",
            Some(r#"{"action":"backup"}"#),
            true,
        ))
        .await
        .unwrap();
    let snapshot: Value =
        serde_json::from_slice(&to_bytes(result.into_body(), 4096).await.unwrap()).unwrap();
    let path = format!("/api/v2/backups/{}", snapshot["file"].as_str().unwrap());
    assert_eq!(
        api.clone()
            .oneshot(request(&path, None, false))
            .await
            .unwrap()
            .status(),
        401
    );
    let copy = api
        .clone()
        .oneshot(request(&path, None, true))
        .await
        .unwrap();
    assert_eq!(copy.status(), 200);
    assert_eq!(copy.headers()["cache-control"], "no-store");
    use sha2::Digest;
    let data = to_bytes(copy.into_body(), 4 * 1024 * 1024).await.unwrap();
    assert_eq!(
        format!("{:x}", sha2::Sha256::digest(&data)),
        snapshot["sha"]
    );
    let sha = snapshot["sha"].as_str().unwrap();
    for (owner, hash, expected) in [(false, sha, 401), (true, "wrong", 400), (true, sha, 200)] {
        let mut r = request("/api/v2/uploads/restore", Some(""), owner);
        r.headers_mut().insert("x-confirm", hash.parse().unwrap());
        *r.body_mut() = Body::from(data.clone());
        assert_eq!(api.clone().oneshot(r).await.unwrap().status(), expected);
        assert_eq!(dir.path().join("pending-restore").exists(), expected == 200);
    }
    let restored = Connection::open(dir.path().join("pending-restore")).unwrap();
    assert_eq!(
        restored
            .query_row("SELECT count(*) FROM logins", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        0
    );
    assert!(dir.path().join("unit/lab-v2.sqlite3").exists());
}

#[test]
fn rejects_unknown_schema_without_closing_live_leases() {
    let mut db = fixture();
    cmd(&mut db, "a", Reserve, 1).unwrap();
    db.execute_batch("PRAGMA user_version=10").unwrap();
    assert_eq!(ledger::initialize(&mut db, 2), Err(Error::Internal));
    assert!(
        db.query_row("SELECT closed IS NULL FROM leases", [], |r| r
            .get::<_, bool>(0))
            .unwrap()
    );
}

#[test]
fn startup_rejects_orphans_and_uses_extra_sync() {
    let mut db = fixture();
    assert_eq!(
        db.query_row("PRAGMA synchronous", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        3
    );
    db.execute_batch("PRAGMA foreign_keys=OFF;INSERT INTO bandwidth(customer) VALUES('missing')")
        .unwrap();
    assert_eq!(ledger::initialize(&mut db, 1), Err(Error::Internal));
}

#[test]
fn admin_can_see_a_full_pool() {
    let mut db = fixture();
    db.execute_batch("WITH RECURSIVE users(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM users WHERE i<128) INSERT INTO customers(id,checkpoint,seen) SELECT printf('guest%d',i),0,i FROM users").unwrap();
    let view = network::report(&db, &Default::default(), 500).unwrap();
    assert_eq!(view["clients"].as_array().unwrap().len(), 128);
    assert_eq!(view["clients"][127]["client"], 3);
    cmd(&mut db, "a", Reserve, 501).unwrap();
}

#[test]
fn customer_schema_upgrade_preserves_old_credit_and_detects_stale_merge() {
    use customers::{Operation::*, manage};
    let mut db = Connection::open_in_memory().unwrap();
    for migration in [
        include_str!("../../../db/migrations/001_lab.sql"),
        include_str!("../../../db/migrations/002_network.sql"),
        include_str!("../../../db/migrations/003_shop.sql"),
        include_str!("../../../db/migrations/004_controls.sql"),
        include_str!("../../../db/migrations/005_stations.sql"),
    ] {
        db.execute_batch(migration).unwrap();
    }
    db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused,pauses) VALUES('a',0,60001,1,1),('b',0,70002,1,2);").unwrap();
    ledger::initialize(&mut db, 20).unwrap();
    assert_eq!(
        manage(
            &mut db,
            21,
            1,
            0,
            "self",
            Merge {
                target: 1,
                destination_revision: 0
            }
        ),
        Err(Error::Invalid)
    );
    manage(
        &mut db,
        22,
        1,
        0,
        "combine",
        Merge {
            target: 2,
            destination_revision: 0,
        },
    )
    .unwrap();
    let actual: (i64, i64, i64) = db
        .query_row(
            "SELECT remaining,pauses,paused FROM customers WHERE id='b'",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .unwrap();
    assert_eq!(actual, (130003, 3, 1));
    assert_eq!(
        manage(
            &mut db,
            23,
            1,
            0,
            "repeat",
            Merge {
                target: 2,
                destination_revision: 0
            }
        ),
        Err(Error::Conflict)
    );
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        9
    );
}

#[test]
fn scheduled_terms_survive_saved_coins_and_owner_edits() {
    let mut db = fixture();
    let set = |version, mb, cap, validity, penalty, points| shop::Edit::Rate {
        pulses: 1,
        minutes: 60,
        bonus: 10,
        hours: 1,
        version,
        terms: pricing::Terms {
            down: if version == 0 { 1250 } else { 3000 },
            up: if version == 0 { 800 } else { 400 },
            starts: 100,
            mb,
            validity,
            cap,
            penalty,
            points,
        },
    };
    shop::update(&mut db, 1, set(0, 50, 2, 4, 10, 2)).unwrap();
    let first = reserve(&mut db, "a", 99);
    coin(&mut db, &first, &random_id(), 1, 101).unwrap();
    cmd(&mut db, "a", Cancel { lease: first }, 102).unwrap();
    shop::update(&mut db, 103, set(1, 100, 5, 2, 30, 6)).unwrap();
    let second = reserve(&mut db, "a", 104);
    coin(&mut db, &second, &random_id(), 1, 105).unwrap();
    let res = cmd(&mut db, "a", Finish { lease: second }, 106).unwrap();
    assert_eq!(res["seconds"], 7800);
    let pass = ledger::view(&db, "a", 106).unwrap();
    assert_eq!(pass["down"], 1250);
    assert_eq!(pass["up"], 400);
    assert_eq!(pass["quota"], 150000000);
    assert_eq!(pass["expires"], 7200106);
    assert_eq!(pass["penalty"], 30);
    assert_eq!(pass["rewards"]["balance"], 8);
    assert_eq!(pass["rewards"]["history"].as_array().unwrap().len(), 1);
    ledger::expire(&db, 7200106).unwrap();
    assert_eq!(pricing::effective(&db, "a").unwrap(), (4000, 1000));
    assert_eq!(ledger::view(&db, "a", 7200106).unwrap()["remaining_ms"], 0);
}

#[test]
fn points_and_wheel_are_owner_scoped_and_reset_at_manila_midnight() {
    let mut db = fixture();
    let update = |version: i64, odds: i64| {
        serde_json::from_value::<shop::Edit>(json!({"action":"rewards","policy":{"cost":10,"minutes":30,"threshold":1,"small":1,"big":2,"odds":odds,"wheel":1,"version":version}})).unwrap()
    };
    assert_eq!(
        shop::update(&mut db, 0, update(0, 101)),
        Err(Error::Invalid)
    );
    shop::update(&mut db, 1, update(0, 30)).unwrap();
    assert_eq!(
        shop::update(&mut db, 2, update(0, 30)),
        Err(Error::Conflict)
    );
    db.execute(
        "INSERT INTO rewards(customer,at,kind,points,minutes) VALUES('a',0,'Purchase',1,0)",
        [],
    )
    .unwrap();
    assert_eq!(
        cmd(&mut db, "a", Reward { version: 1 }, 3),
        Err(Error::Conflict)
    );
    assert_eq!(
        cmd(&mut db, "b", Spin { version: 1 }, 4),
        Err(Error::Conflict)
    );
    let midnight = 16 * 3600000;
    cmd(&mut db, "a", Spin { version: 1 }, midnight - 1).unwrap();
    cmd(&mut db, "a", Spin { version: 1 }, midnight).unwrap();
    assert_eq!(
        cmd(&mut db, "a", Spin { version: 1 }, midnight + 1),
        Err(Error::Conflict)
    );
    assert_eq!(pricing::info(&db, "a", midnight).unwrap()["balance"], 1);
    assert_eq!(pricing::history(&db, Some("b")).unwrap(), json!([]));
}

#[test]
fn busy_station_rejects_selection_and_reader_timeout_is_visible() {
    let mut db = fixture();
    stations::edit(
        &mut db,
        1,
        stations::Edit::Create {
            name: "Deck".into(),
        },
    )
    .unwrap();
    cmd(&mut db, "a", Select { station: 2 }, 2).unwrap();
    let lease = reserve(&mut db, "a", 3);
    assert_eq!(
        cmd(&mut db, "b", Select { station: 2 }, 4),
        Err(Error::Conflict)
    );
    cmd(&mut db, "a", Cancel { lease }, 5).unwrap();
    db.execute(
        "UPDATE stations SET reader_hash='paired',heartbeat=20 WHERE id=2",
        [],
    )
    .unwrap();
    for (n, offline) in [(19, true), (20, false), (15020, false), (15021, true)] {
        let row = &ledger::view(&db, "a", n).unwrap()["stations"][1];
        assert_eq!(row["offline"], offline);
        assert!(row.get("heartbeat").is_none() && row.get("reader_hash").is_none());
    }
}
#[test]
fn voucher_throttle_expires_independently() {
    let mut db = fixture();
    let issued = shop::update(
        &mut db,
        0,
        shop::Edit::Issue {
            minutes: 15,
            count: 2,
            days: 1,
        },
    )
    .unwrap();
    let pass = |i: usize| Redeem {
        code: issued["codes"][i]["code"].as_str().unwrap().into(),
    };
    for n in 1..=5 {
        assert_eq!(
            cmd(
                &mut db,
                "a",
                Redeem {
                    code: "INVALID".into()
                },
                n
            ),
            Err(Error::Voucher)
        );
    }
    assert_eq!(cmd(&mut db, "a", pass(0), 60000), Err(Error::Limited));
    assert_eq!(cmd(&mut db, "b", pass(1), 60000).unwrap()["seconds"], 900);
    assert_eq!(cmd(&mut db, "a", pass(0), 60001).unwrap()["seconds"], 900);
}
#[test]
fn stopping_blocks_payment_until_restart() {
    let mut db = fixture();
    db.execute("INSERT INTO stopping VALUES(1)", []).unwrap();
    assert_eq!(cmd(&mut db, "a", Reserve, 10), Err(Error::Busy));
    ledger::initialize(&mut db, 20).unwrap();
    assert!(cmd(&mut db, "a", Reserve, 21).is_ok());
}

#[test]
fn manual_privacy_respects_stored_credit_and_age() {
    let mut db = fixture();
    db.execute_batch("UPDATE customers SET alias='Example';")
        .unwrap();
    let clear = |db: &mut Connection, n, c| {
        customers::manage(db, n, c, 0, "owner request", customers::Operation::Forget)
    };
    assert_eq!(clear(&mut db, 100, 2), Err(Error::Conflict));
    let lease = reserve(&mut db, "a", 1000);
    coin(&mut db, &lease, &random_id(), 5, 1200).unwrap();
    cmd(&mut db, "a", Cancel { lease }, 1500).unwrap();
    assert_eq!(clear(&mut db, 200000000, 1), Err(Error::Conflict));
    clear(&mut db, 200000000, 2).unwrap();
    assert_eq!(
        ledger::view(&db, "a", 200000000).unwrap()["credit_cents"],
        500
    );
    assert_eq!(
        db.query_row("SELECT alias FROM customers WHERE id='b'", [], |r| r
            .get::<_, String>(0))
            .unwrap(),
        ""
    );
}
#[test]
fn cooldown_starts_at_last_empty_even_when_earliest_ages_out() {
    let mut db = fixture();
    for n in [1, 200000, 299990] {
        let lease = reserve(&mut db, "a", n);
        cmd(&mut db, "a", Cancel { lease }, n + 1).unwrap();
    }
    assert_eq!(
        ledger::view(&db, "a", 300050).unwrap()["cooldown_ms"],
        59941
    );
    assert_eq!(ledger::view(&db, "a", 359991).unwrap()["cooldown_ms"], 0);
}

#[test]
fn station_switch_preserves_time_and_obeys_lock() {
    let mut db = fixture();
    stations::edit(
        &mut db,
        1,
        stations::Edit::Create {
            name: "Second".into(),
        },
    )
    .unwrap();
    let lease = reserve(&mut db, "a", 2);
    coin(&mut db, &lease, &random_id(), 1, 3).unwrap();
    cmd(&mut db, "a", Finish { lease }, 4).unwrap();
    assert_eq!(
        cmd(&mut db, "a", Select { station: 2 }, 5),
        Err(Error::Conflict)
    );
    cmd(&mut db, "a", Pause { revision: 1 }, 6).unwrap();
    assert_eq!(
        cmd(&mut db, "a", Select { station: 2 }, 7),
        Err(Error::Conflict)
    );
    let balance = ledger::view(&db, "a", 8).unwrap()["remaining_ms"].clone();
    db.execute("UPDATE station_switch SET locked=0", [])
        .unwrap();
    cmd(&mut db, "a", Select { station: 2 }, 9).unwrap();
    assert_eq!(ledger::view(&db, "a", 10).unwrap()["remaining_ms"], balance);
}

#[test]
fn payment_window_only_extends_and_expires_at_hard_cap() {
    let mut db = fixture();
    db.execute("UPDATE temp.slot_config SET first=60,extension=10", [])
        .unwrap();
    let lease = reserve(&mut db, "a", 0);
    let deadline = |db: &Connection| {
        db.query_row(
            "SELECT deadline FROM leases WHERE closed IS NULL",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap()
    };
    assert_eq!(deadline(&db), 60000);
    coin(&mut db, &lease, &random_id(), 1, 1000).unwrap();
    assert_eq!(deadline(&db), 60000);
    for n in (59000..120000).step_by(9000) {
        coin(&mut db, &lease, &random_id(), 1, n).unwrap();
        assert_eq!(deadline(&db), (n + 10000).min(120000));
    }
    assert!(cmd(&mut db, "b", Reserve, 119999).is_err());
    let other = reserve(&mut db, "b", 120000);
    assert_ne!(other, lease);
    assert!(coin(&mut db, &lease, &random_id(), 1, 120001).is_err());
    assert_eq!(ledger::view(&db, "b", 120001).unwrap()["credit_cents"], 0);
    assert_eq!(ledger::view(&db, "a", 120001).unwrap()["credit_cents"], 800);
}

#[test]
fn print_templates_are_revisioned_and_never_accept_markup() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 1).unwrap();
    let ticket = |tag: &str, text: &str| {
        serde_json::from_value(json!({"action":"ticket","revision":0,"lines":[{"tag":tag,"text":text,"align":"center","color":"#abc023"}]})).unwrap()
    };
    for (tag, text) in [
        ("script", "Hello"),
        ("em", "{{secret}}"),
        ("span", "<iframe>"),
    ] {
        assert!(business::apply(&mut db, 2, ticket(tag, text)).is_err());
    }
    business::apply(&mut db, 2, ticket("em", "{{heading}} · {{price}}")).unwrap();
    assert!(business::apply(&mut db, 3, ticket("em", "Retry")).is_err());
    ledger::initialize(&mut db, 4).unwrap();
    let saved = &business::settings(&db).unwrap()["ticket"];
    assert_eq!(saved["revision"], 1);
    assert_eq!(saved["lines"][0]["text"], "{{heading}} · {{price}}");
}
#[test]
fn plans_apply_atomically_and_preserve_saved_coins() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 1).unwrap();
    let save = || shop::Edit::Saveplan {
        name: "Normal".into(),
        versions: [0; 3],
    };
    shop::update(&mut db, 1, save()).unwrap();
    assert!(shop::update(&mut db, 2, save()).is_err());
    db.execute(
        "UPDATE tariffs SET minutes=35,version=1,bonus=1,until_ms=9000000",
        [],
    )
    .unwrap();
    let apply = || shop::Edit::Applyplan {
        id: 1,
        versions: [1; 3],
    };
    db.execute(
        "INSERT INTO customers(id,checkpoint,seen) VALUES('a',1,1)",
        [],
    )
    .unwrap();
    let lease = cmd(&mut db, "a", Reserve, 3).unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(shop::update(&mut db, 4, apply()), Err(Error::Busy));
    ledger::burst(
        &mut db,
        ledger::Burst {
            lease: lease.clone(),
            event: random_id(),
            pulses: 1,
        },
        5,
    )
    .unwrap();
    cmd(&mut db, "a", Cancel { lease }, 6).unwrap();
    ledger::initialize(&mut db, 7).unwrap();
    shop::update(&mut db, 8, apply()).unwrap();
    assert!(shop::update(&mut db, 8, apply()).is_err());
    let rows = shop::rates(&db, 9).unwrap();
    assert_eq!(rows[0]["minutes"], 15);
    assert_eq!(rows[2]["bonus"], 0);
    assert_eq!(ledger::view(&db, "a", 10).unwrap()["credit_seconds"], 2160);
    shop::update(&mut db, 11, shop::Edit::Deleteplan { id: 1 }).unwrap();
    assert_eq!(shop::report(&db, 12).unwrap()["plans"], json!([]));
}

#[test]
fn shared_voucher_seats_survive_restart_and_cannot_repeat() {
    let mut db = fixture();
    let issue = shop::update(
        &mut db,
        0,
        shop::Edit::Issue {
            minutes: 15,
            count: 2,
            days: 1,
        },
    )
    .unwrap();
    db.execute_batch("INSERT INTO voucher_capacity SELECT id,2 FROM vouchers; INSERT INTO voucher_speed SELECT id,1750,500 FROM vouchers; INSERT INTO customers(id,checkpoint) VALUES('c',0)").unwrap();
    let redeem = |i: usize| Redeem {
        code: issue["codes"][i]["code"].as_str().unwrap().into(),
    };
    cmd(&mut db, "a", redeem(0), 1).unwrap();
    cmd(&mut db, "a", redeem(1), 2).unwrap();
    ledger::initialize(&mut db, 3).unwrap();
    assert_eq!(pricing::effective(&db, "a").unwrap(), (1750, 500));
    db.execute("UPDATE extra_claims SET customer=NULL", [])
        .unwrap();
    assert_eq!(cmd(&mut db, "a", redeem(0), 4), Err(Error::Voucher));
    cmd(&mut db, "b", redeem(0), 5).unwrap();
    assert_eq!(cmd(&mut db, "c", redeem(0), 6), Err(Error::Voucher));
    assert_eq!(pricing::effective(&db, "b").unwrap(), (1750, 500));
    db.execute("UPDATE vouchers SET revoked=7 WHERE used IS NULL", [])
        .unwrap();
    assert_eq!(cmd(&mut db, "b", redeem(1), 8), Err(Error::Voucher));
    assert_eq!(
        db.query_row("SELECT sum(remaining) FROM customers", [], |r| r
            .get::<_, i64>(0))
            .unwrap()
            / 1000,
        2699
    );
}

#[test]
fn session_speed_is_revisioned_and_never_raises_device_limit() {
    use customers::Operation::Speed;
    let mut db = fixture();
    db.execute(
        "UPDATE customers SET remaining=60000,paused=1 WHERE id='a'",
        [],
    )
    .unwrap();
    let change = |db: &mut Connection, revision| {
        customers::manage(
            db,
            1,
            1,
            revision,
            "Rate edit",
            Speed {
                down: 750,
                up: 8000,
            },
        )
    };
    change(&mut db, 0).unwrap();
    assert_eq!(pricing::effective(&db, "a").unwrap(), (750, 1000));
    assert!(change(&mut db, 0).is_err());
    db.execute("UPDATE customers SET remaining=0 WHERE id='a'", [])
        .unwrap();
    assert_eq!(pricing::effective(&db, "a").unwrap(), (4000, 1000));
    assert!(change(&mut db, 1).is_err());
}

#[test]
fn pending_void_cannot_change_sales_or_cross_wallet_boundaries() {
    let mut db = fixture();
    let first = reserve(&mut db, "a", 100);
    let event = random_id();
    coin(&mut db, &first, &event, 1, 101).unwrap();
    let correct = |db: &mut Connection, client, reason: &str| {
        let rev = db
            .query_row(
                "SELECT revision FROM customers JOIN bandwidth ON customer=id WHERE client=?1",
                [client],
                |r| r.get(0),
            )
            .unwrap();
        customers::manage(
            db,
            110,
            client,
            rev,
            reason,
            customers::Operation::Void {
                event: event.clone(),
            },
        )
    };
    assert!(correct(&mut db, 1, "active").is_err());
    cmd(&mut db, "a", Cancel { lease: first }, 102).unwrap();
    assert!(correct(&mut db, 2, "wrong wallet").is_err());
    assert!(correct(&mut db, 1, " ").is_err());
    correct(&mut db, 1, "Duplicate sensor pulse").unwrap();
    assert!(correct(&mut db, 1, "twice").is_err());
    ledger::initialize(&mut db, 120).unwrap();
    assert_eq!(ledger::view(&db, "a", 121).unwrap()["credit_cents"], 0);
    let next = reserve(&mut db, "a", 122);
    coin(&mut db, &next, &random_id(), 5, 123).unwrap();
    cmd(&mut db, "a", Finish { lease: next }, 124).unwrap();
    assert_eq!(
        db.query_row("SELECT sum(cents) FROM receipts", [], |r| r
            .get::<_, i64>(0))
            .unwrap(),
        500
    );
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM audit WHERE detail LIKE '%Duplicate sensor pulse%'",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
}
#[test]
fn fixed_pass_does_not_shorten_an_existing_balance() {
    let mut db = fixture();
    let issue = shop::update(
        &mut db,
        0,
        shop::Edit::Issue {
            minutes: 15,
            count: 1,
            days: 1,
        },
    )
    .unwrap();
    db.execute(
        "INSERT INTO fixed_validity SELECT id,5000 FROM vouchers",
        [],
    )
    .unwrap();
    db.execute("UPDATE customers SET remaining=10000 WHERE id='a'", [])
        .unwrap();
    let redeem = || Redeem {
        code: issue["codes"][0]["code"].as_str().unwrap().into(),
    };
    assert_eq!(cmd(&mut db, "a", redeem(), 10), Err(Error::Conflict));
    cmd(&mut db, "b", redeem(), 11).unwrap();
    assert_eq!(ledger::view(&db, "b", 12).unwrap()["expires"], 5000);
    ledger::expire(&db, 5000).unwrap();
    assert_eq!(ledger::view(&db, "b", 5000).unwrap()["remaining_ms"], 0);
}

#[test]
fn points_are_earned_and_spent_at_the_selected_station() {
    let mut db = fixture();
    db.execute_batch("INSERT INTO stations(id,name) VALUES(2,'South');INSERT INTO rewards(customer,at,kind,points,minutes) VALUES('a',0,'Purchase',100,0); UPDATE reward_policy SET cost=10;").unwrap();
    cmd(&mut db, "a", Select { station: 2 }, 1).unwrap();
    assert_eq!(pricing::balance(&db, "a").unwrap(), 0);
    assert_eq!(pricing::history(&db, Some("a")).unwrap(), json!([]));
    assert!(cmd(&mut db, "a", Reward { version: 0 }, 2).is_err());
    db.execute(
        "INSERT INTO rewards(customer,at,kind,points,minutes) VALUES('a',3,'Voucher',25,0)",
        [],
    )
    .unwrap();
    ledger::initialize(&mut db, 4).unwrap();
    assert_eq!(pricing::balance(&db, "a").unwrap(), 25);
    cmd(&mut db, "a", Reward { version: 0 }, 5).unwrap();
    assert_eq!(pricing::balance(&db, "a").unwrap(), 15);
    assert_eq!(pricing::history(&db, Some("a")).unwrap()[0]["station"], 2);
    db.execute("UPDATE customers SET remaining=0 WHERE id='a'", [])
        .unwrap();
    cmd(&mut db, "a", Select { station: 1 }, 6).unwrap();
    assert_eq!(pricing::balance(&db, "a").unwrap(), 100);
}
