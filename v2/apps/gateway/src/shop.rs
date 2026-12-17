use super::*;
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;

pub fn log(
    db: &Connection,
    now: i64,
    actor: &str,
    detail: &str,
    customer: Option<&str>,
) -> Result<()> {
    db.execute("INSERT INTO audit(at,actor,detail,client) VALUES(?1,?2,?3,(SELECT client FROM bandwidth WHERE customer=?4))",params![now,actor,detail,customer])?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Edit {
    Saveplan {
        name: String,
        versions: [i64; 3],
    },
    Applyplan {
        id: i64,
        versions: [i64; 3],
    },
    Deleteplan {
        id: i64,
    },
    Rewards {
        policy: pricing::Rewards,
    },
    Face {
        channel: i64,
        pesos: i64,
        note: String,
        enabled: bool,
        version: i64,
    },
    Rate {
        #[serde(default)]
        terms: pricing::Terms,
        pulses: i64,
        minutes: i64,
        bonus: i64,
        hours: i64,
        version: i64,
    },
    Issue {
        minutes: i64,
        count: i64,
        days: i64,
    },
    Revoke {
        id: i64,
    },
    Session {
        client: i64,
        revision: i64,
        op: String,
        alias: Option<String>,
    },
}
pub async fn edit(
    State(a): State<App>,
    h: HeaderMap,
    Json(edit): Json<Edit>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let result = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            update(&mut s.db, n, edit)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(result))
}

pub fn update(db: &mut Connection, now: i64, edit: Edit) -> Result<Value> {
    let tx = db.transaction()?;
    let mut result = json!({"ok":true});
    let check = |versions: [i64; 3]| -> Result<()> {
        let mut stmt = tx.prepare("SELECT version FROM tariffs ORDER BY pulses")?;
        if stmt
            .query_map([], |r| r.get::<_, i64>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?
            != versions
        {
            return Err(Error::Conflict);
        }
        Ok(())
    };
    match edit {
        Edit::Face {
            channel,
            pesos,
            note,
            enabled,
            version,
        } => {
            if !(1..=1000).contains(&pesos)
                || !matches!(channel, 1 | 5 | 10)
                || note.chars().count() > 80
                || note.chars().any(char::is_control)
            {
                return Err(Error::Invalid);
            }
            if tx
                .prepare("SELECT 1 FROM leases WHERE closed IS NULL")?
                .exists([])?
            {
                return Err(Error::Busy);
            }
            if tx.execute(
                "UPDATE tariffs SET version=version+1 WHERE pulses=?1 AND version=?2",
                params![channel, version],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            if tx.execute(
                "UPDATE OR IGNORE coin_faces SET pesos=?2,enabled=?3,note=?4 WHERE channel=?1",
                params![channel, pesos, enabled, note.trim()],
            )? != 1
                || !tx
                    .prepare("SELECT 1 FROM coin_faces WHERE enabled=1")?
                    .exists([])?
            {
                return Err(Error::Conflict);
            }
            log(
                &tx,
                now,
                "Owner",
                &format!("Coin channel {channel}: PHP {pesos}, enabled={enabled}"),
                None,
            )?;
        }
        Edit::Saveplan { name, versions } => {
            check(versions)?;
            let name = name.trim();
            if name.is_empty() || name.chars().count() > 32 || name.chars().any(char::is_control) {
                return Err(Error::Invalid);
            }
            if tx.execute("INSERT OR IGNORE INTO price_sets(name) SELECT ?1 WHERE (SELECT count(*) FROM price_sets)<16",[name])?!=1{return Err(Error::Conflict)}
            let id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO saved_speed SELECT ?1,pulses,down,up FROM rate_speed",
                [id],
            )?;
            if tx.execute("INSERT INTO saved_rates SELECT ?1,pulses,minutes,mb,validity,cap,penalty,points FROM tariffs",[id])?!=3{return Err(Error::Conflict)}
            log(
                &tx,
                now,
                "Owner",
                &format!("Saved rate set #{id} · {name}"),
                None,
            )?;
        }
        Edit::Applyplan { id, versions } => {
            check(versions)?;
            if tx
                .prepare("SELECT 1 FROM leases WHERE closed IS NULL")?
                .exists([])?
            {
                return Err(Error::Busy);
            }
            tx.execute("UPDATE rate_speed SET down=coalesce((SELECT s.down FROM saved_speed s WHERE s.plan=?1 AND s.pulses=rate_speed.pulses),0),up=coalesce((SELECT s.up FROM saved_speed s WHERE s.plan=?1 AND s.pulses=rate_speed.pulses),0)",[id])?;
            if tx.execute("UPDATE tariffs SET (minutes,mb,validity,cap,penalty,points)=(SELECT minutes,mb,validity,cap,penalty,points FROM saved_rates s WHERE s.plan=?1 AND s.pulses=tariffs.pulses),starts=0,bonus=0,until_ms=0,version=version+1 WHERE pulses IN (SELECT pulses FROM saved_rates WHERE plan=?1)",[id])?!=3{return Err(Error::Conflict)}
            log(
                &tx,
                now,
                "Owner",
                &format!("Applied rate set #{id} and reset global promotions"),
                None,
            )?;
        }
        Edit::Deleteplan { id } => {
            if tx.execute("DELETE FROM price_sets WHERE id=?1", [id])? != 1 {
                return Err(Error::Conflict);
            }
            log(&tx, now, "Owner", &format!("Removed rate set #{id}"), None)?;
        }
        Edit::Rewards { policy } => {
            pricing::configure(&tx, policy)?;
            log(
                &tx,
                now,
                "Owner",
                "Updated loyalty and wheel settings",
                None,
            )?;
        }
        Edit::Rate {
            terms: t,
            pulses,
            minutes,
            bonus,
            hours,
            version,
        } => {
            if !matches!(pulses, 1 | 5 | 10)
                || !(1..=10080).contains(&minutes)
                || !(0..=10080).contains(&bonus)
                || !(0..=8760).contains(&hours)
                || (bonus > 0 && hours == 0)
            {
                return Err(Error::Invalid);
            }
            if tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL)",
                [],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(Error::Busy);
            }
            if !(0..=1000000).contains(&t.mb)
                || !(0..=8760).contains(&t.validity)
                || !(0..=100).contains(&t.cap)
                || !(0..=3600).contains(&t.penalty)
                || !(0..=100000).contains(&t.points)
                || !(0..=4102444800000).contains(&t.starts)
            {
                return Err(Error::Invalid);
            }
            let start = if t.starts == 0 { now } else { t.starts };
            let end = if bonus > 0 {
                start + hours * 3600000
            } else {
                0
            };
            if !pricing::speeds_valid(t.down, t.up) {
                return Err(Error::Invalid);
            }
            if tx.execute(
                "UPDATE rate_speed SET down=?1,up=?2 WHERE pulses=?3",
                params![t.down, t.up, pulses],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            tx.execute("UPDATE tariffs SET starts=?1,mb=?2,validity=?3,cap=?4,penalty=?5,points=?6 WHERE pulses=?7",params![start,t.mb,t.validity,t.cap,t.penalty,t.points,pulses])?;
            if tx.execute("UPDATE tariffs SET minutes=?1,bonus=?2,until_ms=?3,version=version+1 WHERE pulses=?4 AND version=?5",params![minutes,bonus,end,pulses,version])?!=1{return Err(Error::Conflict)}
            log(
                &tx,
                now,
                "Owner",
                &format!("Channel {pulses}: {minutes} min + {bonus} bonus for {hours} h"),
                None,
            )?;
        }
        Edit::Issue {
            minutes,
            count,
            days,
        } => {
            if !(1..=10080).contains(&minutes)
                || !(1..=50).contains(&count)
                || !(1..=365).contains(&days)
            {
                return Err(Error::Invalid);
            }
            let mut codes = vec![];
            for _ in 0..count {
                let code = random_id()[..20].to_ascii_uppercase();
                tx.execute(
                    "INSERT INTO vouchers(digest,minutes,issued,expires) VALUES(?1,?2,?3,?4)",
                    params![auth::digest(&code), minutes, now, now + days * 86400000],
                )?;
                codes.push(json!({"id":tx.last_insert_rowid(),"code":code}));
            }
            log(
                &tx,
                now,
                "Owner",
                &format!("Issued {count} × {minutes} min vouchers, {days} days"),
                None,
            )?;
            result = json!({"codes":codes});
        }
        Edit::Revoke { id } => {
            if tx.execute("UPDATE vouchers SET revoked=?1 WHERE id=?2 AND used IS NULL AND revoked IS NULL AND expires>?1",params![now,id])?!=1{return Err(Error::Conflict)}
            log(&tx, now, "Owner", &format!("Revoked voucher #{id}"), None)?;
        }
        Edit::Session {
            client,
            revision,
            op,
            alias,
        } => {
            let id: String = tx
                .query_row(
                    "SELECT customer FROM bandwidth WHERE client=?1",
                    [client],
                    |r| r.get(0),
                )
                .optional()?
                .ok_or(Error::Invalid)?;
            ledger::checkpoint(&tx, now)?;
            customers::allowed(&tx, &id)?;
            let changed=match op.as_str(){
 "rename"=>{
 let name=alias.as_deref().unwrap_or("").trim();
 if name.chars().count()>32||name.chars().any(char::is_control){return Err(Error::Invalid)}
 tx.execute("UPDATE customers SET alias=?3,revision=revision+1 WHERE id=?1 AND revision=?2",params![id,revision,name])?
 }
 "pause"|"resume"=>{
 if op=="resume"&&network::held(&tx)?{return Err(Error::Outage)}
 tx.execute("UPDATE customers SET paused=?3,seen=?4,checkpoint=?4,revision=revision+1 WHERE id=?1 AND revision=?2 AND remaining>0 AND paused!=?3",params![id,revision,op=="pause",now])?
 }
 "end"=>tx.execute("UPDATE customers SET paused=0,remaining=0,revision=revision+1 WHERE id=?1 AND revision=?2 AND remaining>0",params![id,revision])?,
 _=>return Err(Error::Invalid)
 };
            if changed != 1 {
                return Err(Error::Conflict);
            }
            log(&tx, now, "Owner", &format!("Customer: {op}"), Some(&id))?;
        }
    }
    tx.commit()?;
    Ok(result)
}

pub fn rates(db: &Connection, now: i64) -> Result<Value> {
    let mut q=db.prepare("SELECT pulses,minutes,CASE WHEN starts<=?1 AND until_ms>?1 THEN bonus ELSE 0 END,until_ms,version,starts,bonus,mb,validity,cap,penalty,points,down,up,f.pesos,f.enabled,f.note FROM tariffs JOIN rate_speed USING(pulses) JOIN coin_faces f ON channel=pulses ORDER BY pulses")?;
    let rows=q.query_map([now],|r|Ok(json!({"pesos":r.get::<_,i64>(14)?,"enabled":r.get::<_,bool>(15)?,"note":r.get::<_,String>(16)?,"down":r.get::<_,u32>(12)?,"up":r.get::<_,u32>(13)?,"starts":r.get::<_,i64>(5)?,"scheduled":r.get::<_,i64>(6)?,"mb":r.get::<_,i64>(7)?,"validity":r.get::<_,i64>(8)?,"cap":r.get::<_,i64>(9)?,"penalty":r.get::<_,i64>(10)?,"points":r.get::<_,i64>(11)?,"pulses":r.get::<_,i64>(0)?,"minutes":r.get::<_,i64>(1)?,"bonus":r.get::<_,i64>(2)?,"until":r.get::<_,i64>(3)?,"version":r.get::<_,i64>(4)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}

pub fn report(db: &Connection, now: i64) -> Result<Value> {
    let mut plans=db.prepare("SELECT p.id,p.name,group_concat(s.minutes, '/') FROM price_sets p JOIN saved_rates s ON s.plan=p.id GROUP BY p.id ORDER BY p.id")?;
    let plans=plans.query_map([],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,"minutes":r.get::<_,String>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q=db.prepare("SELECT id,minutes,expires,CASE WHEN used IS NOT NULL THEN 'Used' WHEN revoked IS NOT NULL THEN 'Revoked' WHEN expires<=?1 THEN 'Expired' ELSE 'Ready' END,batch,issued,used,mb,points,station,(SELECT client FROM bandwidth WHERE customer=vouchers.customer),coalesce((SELECT pesos FROM voucher_labels WHERE voucher=vouchers.id),0),coalesce((SELECT seats FROM voucher_capacity WHERE voucher=vouchers.id),1),(SELECT count(*) FROM extra_claims WHERE voucher=vouchers.id)+(used IS NOT NULL) FROM vouchers ORDER BY id DESC LIMIT 100")?;
    let vouchers=q.query_map([now],|r|Ok(json!({"users":r.get::<_,i64>(12)?,"claimed":r.get::<_,i64>(13)?,"pesos":r.get::<_,i64>(11)?,"id":r.get::<_,i64>(0)?,"minutes":r.get::<_,i64>(1)?,"expires":r.get::<_,i64>(2)?,"state":r.get::<_,String>(3)?,"batch":r.get::<_,String>(4)?,"issued":r.get::<_,i64>(5)?,"used":r.get::<_,Option<i64>>(6)?,"mb":r.get::<_,i64>(7)?,"points":r.get::<_,i64>(8)?,"station":r.get::<_,Option<i64>>(9)?,"client":r.get::<_,Option<i64>>(10)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q =
        db.prepare("SELECT id,at,actor,detail,client FROM audit ORDER BY id DESC LIMIT 100")?;
    let audit=q.query_map([],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"at":r.get::<_,i64>(1)?,"actor":r.get::<_,String>(2)?,"detail":r.get::<_,String>(3)?,"client":r.get::<_,Option<i64>>(4)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    // Daily buckets start at midnight in the Philippines.
    let locale = setup::locale(db)?;
    let offset = if locale["zone"] == "UTC" { 0 } else { 28800000 };
    let start = (now + offset).div_euclid(86400000) * 86400000 - offset - 6 * 86400000;
    let mut q=db.prepare("WITH RECURSIVE days(t) AS (VALUES(?1) UNION ALL SELECT t+86400000 FROM days WHERE t<?1+6*86400000)
 SELECT t,count(lease),coalesce(sum(cents),0),coalesce(sum(seconds),0),
 (SELECT count(*) FROM vouchers WHERE used>=t AND used<t+86400000)+(SELECT count(*) FROM extra_claims WHERE used>=t AND used<t+86400000),
 coalesce(sum((SELECT sum(b.cents) FROM batches b WHERE b.spent_on=r.lease AND b.source='serial')),0),coalesce(sum(commission),0),(SELECT coalesce(sum(cents),0) FROM expenses WHERE at>=t AND at<t+86400000)
 FROM days LEFT JOIN receipts r ON created>=t AND created<t+86400000 GROUP BY t ORDER BY t DESC")?;
    let daily=q.query_map([start],|r|Ok(json!({"locale":locale,"at":r.get::<_,i64>(0)?,"sales":r.get::<_,i64>(1)?,"cents":r.get::<_,i64>(2)?,"seconds":r.get::<_,i64>(3)?,"uses":r.get::<_,i64>(4)?,"serial":r.get::<_,i64>(5)?,"commission":r.get::<_,i64>(6)?,"expense":r.get::<_,i64>(7)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(
        json!({"plans":plans,"business":business::settings(db)?,"rewards":pricing::policy(db)?,"history":pricing::history(db,None)?,"daily":daily,"rates":rates(db,now)?,"audit":audit,"vouchers":vouchers}),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct GroupGift {
    recipients: Vec<(i64, i64)>,
    minutes: i64,
    reason: String,
}

pub async fn gift(
    State(app): State<App>,
    h: HeaderMap,
    Json(body): Json<GroupGift>,
) -> Result<Json<Value>> {
    let actor = auth::identity(&h, ADMIN_COOKIE)?;
    let result = app
        .run(move |s, n| {
            auth::authorized(&s.db, &actor, n)?;
            group(&mut s.db, &s.network, n, body)
        })
        .await?;
    app.updates.send_replace(());
    Ok(Json(result))
}

pub fn recipients(db: &Connection, net: &network::Network, now: i64) -> Result<Vec<(i64, i64)>> {
    let mut q=db.prepare("SELECT b.client,c.revision FROM customers c JOIN bandwidth b ON b.customer=c.id WHERE c.id=?1 AND c.paused=0 AND c.remaining>max(0,?2-c.checkpoint) AND (c.deadline_ms=0 OR c.deadline_ms>?2) AND NOT EXISTS(SELECT 1 FROM restrictions x WHERE x.customer=c.id)")?;
    let mut out = Vec::new();
    for (ip, id) in &net.bindings {
        if net.leases.contains(ip)
            && let Some(pair) = q
                .query_row(params![id, now], |r| Ok((r.get(0)?, r.get(1)?)))
                .optional()?
        {
            out.push(pair)
        }
    }
    out.sort_unstable();
    Ok(out)
}
fn group(
    db: &mut Connection,
    network: &network::Network,
    at: i64,
    gift: GroupGift,
) -> Result<Value> {
    let reason = gift.reason.trim();
    if reason.is_empty()
        || reason.chars().count() > 80
        || reason.chars().any(char::is_control)
        || !(1..=1440).contains(&gift.minutes)
        || !(1..=128).contains(&gift.recipients.len())
    {
        return Err(Error::Invalid);
    }
    if !network.lab || !network.applied || !network.wan || network::held(db)? {
        return Err(Error::Outage);
    }
    let tx = db.transaction()?;
    ledger::checkpoint(&tx, at)?;
    let mut requested = gift.recipients.clone();
    requested.sort_unstable();
    if requested != recipients(&tx, network, at)? {
        return Err(Error::Conflict);
    }
    let mut seen = std::collections::BTreeSet::new();
    for &(client, revision) in &gift.recipients {
        let id = controls::device(&tx, client, revision)?;
        if !seen.insert(client)
            || !network
                .bindings
                .iter()
                .any(|(ip, who)| who == &id && network.leases.contains(ip))
        {
            return Err(Error::Conflict);
        }
        crate::customers::allowed(&tx, &id)?;
        if tx.execute("UPDATE customers SET remaining=remaining+?1,revision=revision+1 WHERE id=?2 AND remaining>0 AND paused=0 AND NOT EXISTS(SELECT 1 FROM stopping)",params![gift.minutes*60000,id])?!=1{return Err(Error::Conflict)}
        ledger::time_entry(&tx, &id, at, "Group", gift.minutes)?;
        log(
            &tx,
            at,
            "Owner",
            &format!("Group grant +{} min · {reason}", gift.minutes),
            Some(&id),
        )?;
    }
    tx.commit()?;
    Ok(json!({"granted":seen.len()}))
}

#[test]
fn active_group_grants_are_atomic_versioned_and_nonfinancial() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,remaining,checkpoint,paused) VALUES('a',60000,10,0),('b',60000,10,0)").unwrap();
    let mut net = network::Network {
        lab: true,
        applied: true,
        wan: true,
        leases: vec![2],
        ..Default::default()
    };
    net.bindings.insert(2, "a".into());
    net.bindings.insert(3, "b".into());
    let gift = || GroupGift {
        recipients: vec![(1, 0), (2, 0)],
        minutes: 5,
        reason: "Weather".into(),
    };
    assert_eq!(group(&mut db, &net, 10, gift()), Err(Error::Conflict));
    net.leases.push(3);
    let mut partial = gift();
    partial.recipients.pop();
    assert_eq!(group(&mut db, &net, 10, partial), Err(Error::Conflict));
    assert_eq!(group(&mut db, &net, 10, gift()).unwrap()["granted"], 2);
    assert_eq!(group(&mut db, &net, 10, gift()), Err(Error::Conflict));
    let count = |sql| db.query_row(sql, [], |r| r.get::<_, i64>(0)).unwrap();
    assert_eq!(count("SELECT sum(remaining) FROM customers"), 720000);
    assert_eq!(count("SELECT count(*) FROM receipts"), 0);
    assert_eq!(
        count("SELECT count(*) FROM audit WHERE detail LIKE 'Group grant%'"),
        2
    );
}

#[test]
fn face_retirement_and_saved_coin_are_independent() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let op = |version, pesos, enabled| Edit::Face {
        channel: 5,
        pesos,
        note: "New rate".into(),
        enabled,
        version,
    };
    assert!(update(&mut db, 1, op(0, 1, true)).is_err());
    update(&mut db, 2, op(0, 20, true)).unwrap();
    assert!(update(&mut db, 3, op(0, 25, true)).is_err());
    let rates = business::rates(&db, 1, 3).unwrap();
    assert_eq!(rates[2]["pulses"], 20);
    assert_eq!(rates[2]["note"], "New rate");
    db.execute_batch(
        "INSERT INTO customers(id,checkpoint) VALUES('a',0);
    INSERT INTO leases(id,station,customer,started,deadline) VALUES('l',1,'a',4,20000)",
    )
    .unwrap();
    assert!(update(&mut db, 5, op(1, 20, false)).is_err());
    let burst = || ledger::Burst {
        lease: "l".into(),
        event: random_id(),
        pulses: 5,
    };
    ledger::station_burst(&mut db, burst(), 7, "simulator", 1).unwrap();
    db.execute_batch("UPDATE leases SET closed=9,outcome='saved'")
        .unwrap();
    update(&mut db, 10, op(1, 20, false)).unwrap();
    ledger::initialize(&mut db, 11).unwrap();
    assert_eq!(
        business::rates(&db, 1, 12)
            .unwrap()
            .as_array()
            .unwrap()
            .len(),
        2
    );
    assert_eq!(
        db.query_row("SELECT cents FROM batches", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        2000
    );
    update(&mut db, 13, op(2, 15, true)).unwrap();
}
