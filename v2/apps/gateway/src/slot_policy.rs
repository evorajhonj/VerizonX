use super::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::path::Path as Disk;

#[derive(Serialize, Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    version: u32,
    first: i64,
    extend: i64,
    attempts: i64,
    window: i64,
    cooldown: i64,
    pub auto: i64,
    pub low: i64,
    inactive: i64,
    redeemed: i64,
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            version: 0,
            first: 15,
            extend: 30,
            attempts: 3,
            window: 300,
            cooldown: 60,
            auto: 0,
            low: 0,
            inactive: 0,
            redeemed: 0,
        }
    }
}
impl Policy {
    fn validate(&self) -> Result<()> {
        if !(5..=60).contains(&self.first)
            || !(10..=90).contains(&self.extend)
            || !(1..=20).contains(&self.attempts)
            || !(10..=3600).contains(&self.window)
            || !(1..=self.window).contains(&self.cooldown)
            || (self.auto != 0 && !(5..=self.extend - 5).contains(&self.auto))
            || !(0..=3600).contains(&self.low)
            || [self.inactive, self.redeemed]
                .iter()
                .any(|&v| v != 0 && !(7..=3650).contains(&v))
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
    fn install(&self, db: &Connection) -> Result<()> {
        self.validate()?;
        db.execute(
            "INSERT OR REPLACE INTO temp.slot_config VALUES(1,?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
            params![
                self.version,
                self.first,
                self.extend,
                self.attempts,
                self.window,
                self.cooldown,
                self.auto,
                self.low,
                self.inactive,
                self.redeemed
            ],
        )?;
        Ok(())
    }
}
pub fn init(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TEMP TABLE IF NOT EXISTS slot_config(id INTEGER PRIMARY KEY,version,first,extension,attempts,window_s,cooldown,auto,low,inactive,redeemed); CREATE TEMP TABLE IF NOT EXISTS prune_run(day INTEGER PRIMARY KEY);")?;
    Policy::default().install(db)
}
pub fn load(db: &Connection, dir: &Disk) -> Result<()> {
    match fs::read(dir.join("coin-policy.json")) {
        Ok(bytes) => serde_json::from_slice::<Policy>(&bytes)
            .map_err(|_| Error::Invalid)?
            .install(db),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err(Error::Internal),
    }
}
pub fn read(db: &Connection) -> Result<Policy> {
    Ok(
        db.query_row("SELECT * FROM temp.slot_config WHERE id=1", [], |r| {
            Ok(Policy {
                version: r.get(1)?,
                first: r.get(2)?,
                extend: r.get(3)?,
                attempts: r.get(4)?,
                window: r.get(5)?,
                cooldown: r.get(6)?,
                auto: r.get(7)?,
                low: r.get(8)?,
                inactive: r.get(9)?,
                redeemed: r.get(10)?,
            })
        })?,
    )
}
pub async fn save(
    State(a): State<App>,
    h: HeaderMap,
    Json(mut p): Json<Policy>,
) -> Result<Json<Policy>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let out = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            if read(&s.db)?.version != p.version {
                return Err(Error::Conflict);
            }
            if s.db
                .prepare("SELECT 1 FROM leases WHERE closed IS NULL")?
                .exists([])?
            {
                return Err(Error::Busy);
            }
            p.version = p.version.checked_add(1).ok_or(Error::Invalid)?;
            let tx = s.db.transaction()?;
            p.install(&tx)?;
            shop::log(
                &tx,
                n,
                "Owner",
                "Updated coin, pause and data retention policies",
                None,
            )?;
            snapshots::atomic(
                &s.proof.with_file_name("coin-policy.json"),
                &serde_json::to_vec(&p).map_err(|_| Error::Internal)?,
            )
            .map_err(|_| Error::Internal)?;
            tx.commit()?;
            Ok(p)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(out))
}
pub fn auto(db: &mut Connection, pending: Option<&str>, n: i64) -> Result<usize> {
    let delay: i64 = db.query_row("SELECT auto FROM temp.slot_config", [], |r| r.get(0))?;
    if delay == 0 || network::held(db)? {
        return Ok(0);
    }
    let due = {
        let mut q=db.prepare("SELECT l.id,l.customer FROM leases l WHERE l.closed IS NULL AND l.deadline>?1 AND (SELECT max(created) FROM batches WHERE lease=l.id AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))<=?2")?;
        q.query_map(params![n, n - delay * 1000], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?
    };
    let mut count = 0;
    for (lease, id) in due {
        if Some(lease.as_str()) == pending {
            continue;
        }
        let cmd = ledger::Command {
            request: random_id(),
            action: ledger::Action::Finish { lease },
        };
        match ledger::apply(db, &id, cmd, n) {
            Ok(_) => count += 1,
            Err(Error::Banned | Error::Busy | Error::Conflict | Error::Outage) => {}
            Err(e) => return Err(e),
        }
    }
    Ok(count)
}
pub fn retain(db: &mut Connection, n: i64) -> Result<()> {
    let p = read(db)?;
    let days: i64 = db.query_row("SELECT days FROM activity_retention", [], |r| r.get(0))?;
    if p.inactive == 0 && p.redeemed == 0 && days == 0 {
        return Ok(());
    }
    let day = (n + 28800000).div_euclid(86400000);
    if db
        .prepare("SELECT 1 FROM temp.prune_run WHERE day>=?1")?
        .exists([day])?
    {
        return Ok(());
    }
    let tx = db.transaction()?;
    if days > 0 {
        let count=tx.execute("DELETE FROM audit WHERE at<?1 AND id NOT IN (SELECT id FROM audit ORDER BY id DESC LIMIT 100)",[n-days*86400000])?;
        if count > 0 {
            shop::log(
                &tx,
                n,
                "Scheduler",
                &format!("Removed {count} expired activity records"),
                None,
            )?;
        }
    }
    let mut changed = 0;
    if p.redeemed > 0 {
        changed += tx.execute(
            "UPDATE extra_claims SET customer=NULL WHERE used<?1 AND customer IS NOT NULL",
            [n - p.redeemed * 86400000],
        )?;
        changed+=tx.execute("UPDATE vouchers SET customer=NULL WHERE used IS NOT NULL AND used<?1 AND customer IS NOT NULL",[n-p.redeemed*86400000])?;
    }
    if p.inactive > 0 {
        let mut q=tx.prepare("SELECT c.id FROM customers c WHERE c.remaining=0 AND max(c.seen,c.created_at,c.checkpoint)<?1
   AND (c.alias!='' OR EXISTS(SELECT 1 FROM device_links WHERE customer=c.id))
   AND NOT EXISTS(SELECT 1 FROM device_links WHERE customer=c.id AND changed>=?1)
   AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=c.id AND (closed IS NULL OR closed>=?1))
   AND NOT EXISTS(SELECT 1 FROM wifi_members WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM infrastructure WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM restrictions WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM batches WHERE customer=c.id AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))
   AND NOT EXISTS(SELECT 1 FROM rewards WHERE customer=c.id GROUP BY customer HAVING sum(points)>0) LIMIT 500")?;
        let ids = q
            .query_map([n - p.inactive * 86400000], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        drop(q);
        for id in ids {
            tx.execute("DELETE FROM topup_terms WHERE customer=?1", [&id])?;
            tx.execute("DELETE FROM device_links WHERE customer=?1", [&id])?;
            changed += tx.execute(
                "UPDATE customers SET alias='',revision=revision+1 WHERE id=?1",
                [&id],
            )?;
        }
    }
    tx.execute("DELETE FROM temp.prune_run", [])?;
    tx.execute("INSERT INTO temp.prune_run VALUES(?1)", [day])?;
    if changed > 0 {
        shop::log(
            &tx,
            n,
            "Scheduler",
            &format!("Detached {changed} expired identity links"),
            None,
        )?
    }
    tx.commit()?;
    Ok(())
}

#[test]
fn staged_settings_restore_and_quiet_claim_is_exactly_once() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let p = Policy {
        auto: 5,
        first: 12,
        extend: 16,
        attempts: 1,
        cooldown: 10,
        low: 1000,
        ..Default::default()
    };
    fs::write(
        dir.path().join("coin-policy.json"),
        serde_json::to_vec(&p).unwrap(),
    )
    .unwrap();
    load(&db, dir.path()).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0)")
        .unwrap();
    let cmd = |action| ledger::Command {
        request: random_id(),
        action,
    };
    let lease = ledger::apply(&mut db, "a", cmd(ledger::Action::Reserve), 10).unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_owned();
    assert_eq!(ledger::view(&db, "a", 10).unwrap()["lease"]["ms"], 12000);
    ledger::accept(
        &mut db,
        ledger::Burst {
            lease: lease.clone(),
            pulses: 1,
            event: random_id(),
        },
        100,
        "serial",
    )
    .unwrap();
    assert_eq!(ledger::view(&db, "a", 100).unwrap()["lease"]["ms"], 16000);
    assert_eq!(auto(&mut db, None, 5099).unwrap(), 0);
    assert_eq!(auto(&mut db, Some(&lease), 5100).unwrap(), 0);
    assert_eq!(auto(&mut db, None, 5200).unwrap(), 1);
    assert_eq!(auto(&mut db, None, 5300).unwrap(), 0);
    assert_eq!(
        db.query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        1
    );
    let view = ledger::view(&db, "a", 5300).unwrap();
    assert_eq!(view["can_pause"], false);
    assert!(
        ledger::apply(
            &mut db,
            "a",
            cmd(ledger::Action::Pause {
                revision: view["revision"].as_i64().unwrap()
            }),
            5300
        )
        .is_err()
    );
    ledger::apply(&mut db, "b", cmd(ledger::Action::Reserve), 5500).unwrap();
    ledger::expire(&db, 17500).unwrap();
    assert_eq!(ledger::view(&db, "b", 17500).unwrap()["cooldown_ms"], 10000);
    assert_eq!(ledger::view(&db, "a", 17500).unwrap()["cooldown_ms"], 0);
}
#[test]
fn retention_keeps_entitlements_and_bans() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,alias) VALUES('a',1,0,'Old'),('b',1,5000,'Active'),('c',1,0,'Banned'),('d',1,0,'Points');
 INSERT INTO restrictions(customer,created,reason) VALUES('c',1,'Rule');
 INSERT INTO rewards(customer,at,kind,points,minutes) VALUES('d',1,'Voucher',20,0);
 INSERT INTO vouchers(digest,minutes,issued,expires,used,customer) VALUES('hash',5,1,999,2,'a');").unwrap();
    let p = Policy {
        inactive: 7,
        redeemed: 7,
        ..Default::default()
    };
    p.install(&db).unwrap();
    retain(&mut db, 8 * 86400000).unwrap();
    assert_eq!(
        db.query_row("SELECT count(*) FROM customers WHERE alias!=''", [], |r| {
            r.get::<_, i64>(0)
        })
        .unwrap(),
        3
    );
    assert_eq!(
        db.query_row(
            "SELECT count(*) FROM vouchers WHERE used=2 AND customer IS NULL",
            [],
            |r| r.get::<_, i64>(0)
        )
        .unwrap(),
        1
    );
}

pub fn cleanup(
    db: &mut Connection,
    network: &network::Network,
    n: i64,
    days: i64,
    confirm: Option<String>,
) -> Result<Value> {
    if !(1..=3650).contains(&days) {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let mut q=tx.prepare("SELECT c.id,c.revision FROM customers c WHERE c.remaining=0 AND max(c.seen,c.created_at,c.checkpoint)<?1
   AND NOT EXISTS(SELECT 1 FROM cleared_devices WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM device_links WHERE customer=c.id AND changed>=?1)
   AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=c.id AND (closed IS NULL OR closed>=?1))
   AND NOT EXISTS(SELECT 1 FROM wifi_members WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM infrastructure WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM restrictions WHERE customer=c.id)
   AND NOT EXISTS(SELECT 1 FROM batches WHERE customer=c.id AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))
   AND NOT EXISTS(SELECT 1 FROM rewards WHERE customer=c.id GROUP BY customer HAVING sum(points)>0) ORDER BY c.id LIMIT 628")?;
    let ids = q
        .query_map([n - days * 86400000], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    drop(q);
    let selected: Vec<_> = ids
        .into_iter()
        .filter(|(id, _)| !network.bindings.values().any(|v| v == id))
        .take(500)
        .collect();
    let digest = auth::digest(&json!([days, selected]).to_string());
    let Some(proof) = confirm else {
        return Ok(json!({"count":selected.len(),"preview":digest}));
    };
    if proof != digest || selected.is_empty() {
        return Err(Error::Conflict);
    }
    for (id, _) in &selected {
        tx.execute("DELETE FROM topup_terms WHERE customer=?1", [id])?;
        tx.execute("DELETE FROM device_links WHERE customer=?1", [id])?;
        tx.execute(
            "UPDATE customers SET alias='',paused=0,pauses=0,revision=revision+1 WHERE id=?1",
            [id],
        )?;
        tx.execute("INSERT INTO cleared_devices VALUES(?1,?2)", params![id, n])?;
    }
    shop::log(
        &tx,
        n,
        "Owner",
        &format!(
            "Cleared {} finished profiles inactive for {days} days",
            selected.len()
        ),
        None,
    )?;
    tx.commit()?;
    Ok(json!({"count":selected.len()}))
}

#[test]
fn cleanup_rechecks_credit_and_preserves_activity() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,alias) VALUES('a',1,0,'Old'),('b',1,50,'Active'),('c',1,0,'Ban'),('d',1,0,'Connected');
 INSERT INTO restrictions(customer,created,reason) VALUES('c',1,'Rule');
 WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<120) INSERT INTO audit(at,actor,detail) SELECT x,'Owner','Log' FROM n;
 UPDATE activity_retention SET days=7;").unwrap();
    let mut net = network::Network::default();
    net.bindings.insert(20, "d".into());
    let now = 10 * 86400000;
    let preview = cleanup(&mut db, &net, now, 1, None).unwrap();
    assert_eq!(preview["count"], 1);
    let proof = Some(preview["preview"].as_str().unwrap().to_owned());
    db.execute("UPDATE customers SET remaining=50 WHERE id='a'", [])
        .unwrap();
    assert_eq!(
        cleanup(&mut db, &net, now, 1, proof.clone()),
        Err(Error::Conflict)
    );
    db.execute("UPDATE customers SET remaining=0 WHERE id='a'", [])
        .unwrap();
    cleanup(&mut db, &net, now, 1, proof).unwrap();
    assert_eq!(cleanup(&mut db, &net, now, 1, None).unwrap()["count"], 0);
    retain(&mut db, now).unwrap();
    assert_eq!(
        db.query_row("SELECT count(*) FROM audit", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        101
    );
    db.execute("UPDATE customers SET seen=?1 WHERE id='a'", [now])
        .unwrap();
    assert!(
        !db.prepare("SELECT 1 FROM cleared_devices")
            .unwrap()
            .exists([])
            .unwrap()
    );
}
