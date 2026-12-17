//! Customer operations share the ledger lock and commit with their audit records.
use super::*;
use rusqlite::{OptionalExtension, params};

pub fn grants(db: &Connection, client: i64, now: i64) -> Result<Value> {
    const DAY: i64 = 86_400_000;
    let start = (now + 28_800_000).div_euclid(DAY) * DAY - 28_800_000 - 6 * DAY;
    let mut daily = [0i64; 7];
    let mut recent = Vec::new();
    let mut q = db.prepare(
        "WITH device AS (SELECT customer FROM bandwidth WHERE client=?1)
        SELECT created AS at, 'Coin', seconds, cents, station FROM receipts
        WHERE customer=(SELECT customer FROM device) AND created BETWEEN ?2 AND ?3
        UNION ALL SELECT used, 'Voucher', minutes*60, 0, station FROM vouchers
        WHERE customer=(SELECT customer FROM device) AND used BETWEEN ?2 AND ?3
        UNION ALL SELECT e.used,'Voucher',v.minutes*60,0,v.station FROM extra_claims e JOIN vouchers v ON v.id=e.voucher
        WHERE e.customer=(SELECT customer FROM device) AND e.used BETWEEN ?2 AND ?3
        ORDER BY at DESC",
    )?;
    let mut rows = q.query(params![client, start, now])?;
    while let Some(r) = rows.next()? {
        let at: i64 = r.get(0)?;
        let seconds: i64 = r.get(2)?;
        daily[((at - start) / DAY) as usize] += seconds;
        if recent.len() < 12 {
            recent.push(
                json!({"at":at,"source":r.get::<_,String>(1)?,"seconds":seconds,
                "cents":r.get::<_,i64>(3)?,"station":r.get::<_,Option<i64>>(4)?}),
            );
        }
    }
    let mut used = [0i64; 7];
    let mut q=db.prepare("SELECT day,ms FROM billed_days WHERE customer=(SELECT customer FROM bandwidth WHERE client=?1) AND day BETWEEN ?2 AND ?3")?;
    let mut rows = q.query(params![client, start, now])?;
    while let Some(r) = rows.next()? {
        let day: i64 = r.get(0)?;
        used[((day - start) / DAY) as usize] = r.get(1)?;
    }
    Ok(json!({"start":start,"daily":daily,"recent":recent,"used_ms":used}))
}

pub fn allowed(db: &Connection, id: &str) -> Result<()> {
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM restrictions WHERE customer=?1)",
        [id],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(Error::Banned);
    }
    Ok(())
}

#[cfg(any(feature = "net-lab", test))]
pub fn observe(db: &mut Connection, id: &str, ip: &str, mac: &str, n: i64) -> Result<()> {
    allowed(db, id)?;
    let mac = mac.to_ascii_lowercase();
    if mac.len() != 17
        || mac.split(':').count() != 6
        || mac
            .split(':')
            .any(|v| v.len() != 2 || u8::from_str_radix(v, 16).is_err())
    {
        return Err(Error::Invalid);
    }
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM restrictions WHERE mac=?1)",
        [&mac],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(Error::Banned);
    }
    let old:Option<(Option<String>,Option<String>)>=db.query_row("SELECT d.mac,d.ip FROM customers c LEFT JOIN device_links d ON d.customer=c.id WHERE c.id=?1",[id],|r|Ok((r.get(0)?,r.get(1)?))).optional()?;
    let (prior, addr) = old.ok_or(Error::Unauthorized)?;
    if prior.as_ref() == Some(&mac) && addr.as_deref() == Some(ip) {
        return Ok(());
    }
    let tx = db.transaction()?;
    if prior.as_ref() != Some(&mac)
        && tx.execute("DELETE FROM infrastructure WHERE customer=?1", [id])? != 0
    {
        shop::log(
            &tx,
            n,
            "DHCP",
            "Removed access point label after MAC change",
            Some(id),
        )?;
    }
    tx.execute("INSERT INTO device_links VALUES(?1,?2,?3,?4) ON CONFLICT(customer) DO UPDATE SET mac=excluded.mac,ip=excluded.ip,changed=excluded.changed",params![id,mac,ip,n])?;
    tx.execute("UPDATE customers SET revision=revision+1 WHERE id=?1", [id])?;
    shop::log(
        &tx,
        n,
        "DHCP",
        &format!(
            "{} → {mac} · {ip}",
            prior.as_deref().unwrap_or("First lease")
        ),
        Some(id),
    )?;
    tx.commit()?;
    Ok(())
}

#[derive(serde::Deserialize)]
#[serde(tag = "operation", rename_all = "lowercase", deny_unknown_fields)]
pub enum Operation {
    Void {
        event: String,
    },
    Adjust {
        minutes: i64,
    },
    Merge {
        target: i64,
        destination_revision: i64,
    },
    Ban,
    Unban,
    Forget,
    Membership {
        kind: String,
    },
    Speed {
        down: u32,
        up: u32,
    },
    Expiry {
        hours: i64,
    },
    Allowance {
        cap: i64,
    },
    Points {
        delta: i64,
        expected: i64,
    },
    Topup {
        mode: String,
    },
    Markap,
    Unmarkap,
}

pub fn manage(
    db: &mut Connection,
    n: i64,
    client: i64,
    revision: i64,
    reason: &str,
    operation: Operation,
) -> Result<()> {
    let reason = reason.trim();
    if reason.is_empty() || reason.chars().count() > 120 || reason.chars().any(char::is_control) {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let id = controls::device(&tx, client, revision)?;
    ledger::checkpoint(&tx, n)?;
    if !matches!(operation, Operation::Unban) {
        allowed(&tx, &id)?;
    }
    let detail = match operation {
        Operation::Void { event } => {
            let (cents,station):(i64,i64)=tx.query_row("SELECT cents,station FROM batches WHERE event=?1 AND customer=?2 AND spent_on IS NULL AND NOT EXISTS(SELECT 1 FROM deposit_voids WHERE event=?1) AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=?2 AND closed IS NULL)",params![event,id],|r|Ok((r.get(0)?,r.get(1)?))).optional()?.ok_or(Error::Conflict)?;
            tx.execute(
                "INSERT INTO deposit_voids VALUES(?1,?2,?3)",
                params![event, n, reason],
            )?;
            format!("Voided stored deposit {event} · station {station} · {cents} cents · {reason}")
        }
        Operation::Adjust { minutes } => {
            if minutes == 0 || !(-43200..=43200).contains(&minutes) {
                return Err(Error::Invalid);
            }
            let delta = minutes * 60000;
            if tx.execute("UPDATE customers SET remaining=remaining+?2,paused=CASE WHEN remaining+?2=0 THEN 0 WHEN remaining=0 THEN 1 ELSE paused END,pauses=CASE WHEN remaining=0 OR remaining+?2=0 THEN 0 ELSE pauses END,checkpoint=?3 WHERE id=?1 AND remaining+?2>=0",params![id,delta,n])?!=1{return Err(Error::Conflict)}
            ledger::time_entry(&tx, &id, n, "Owner", minutes)?;
            format!("Adjusted {minutes:+} min · {reason}")
        }
        Operation::Merge {
            target,
            destination_revision,
        } => {
            if target == client {
                return Err(Error::Invalid);
            }
            let to = controls::device(&tx, target, destination_revision)?;
            allowed(&tx, &to)?;
            if tx.query_row("SELECT EXISTS(SELECT 1 FROM customers WHERE id IN (?1,?2) AND (quota>0 OR deadline_ms>0 OR cap>0 OR penalty>0 OR EXISTS(SELECT 1 FROM pass_speed WHERE customer=customers.id)))",params![id,to],|r|r.get::<_,bool>(0))?{return Err(Error::Conflict)}
            let (ms, pauses): (i64, i64) = tx
                .query_row(
                    "SELECT remaining,pauses FROM customers WHERE id=?1 AND paused AND remaining>0",
                    [&id],
                    |r| Ok((r.get(0)?, r.get(1)?)),
                )
                .optional()?
                .ok_or(Error::Conflict)?;
            if tx.execute("UPDATE customers SET remaining=remaining+?2,pauses=pauses+?3,revision=revision+1,checkpoint=?4 WHERE id=?1 AND paused AND remaining>0",params![to,ms,pauses,n])?!=1{return Err(Error::Conflict)}
            tx.execute(
                "UPDATE customers SET remaining=0,paused=0,pauses=0 WHERE id=?1",
                [&id],
            )?;
            let msg = format!("Merged {ms} ms from #{client} into #{target} · {reason}");
            shop::log(&tx, n, "Owner", &msg, Some(&to))?;
            msg
        }
        Operation::Membership { kind } => {
            match kind.as_str(){
                "guest" => {
                    if tx.execute("DELETE FROM wifi_members WHERE customer=?1",[&id])?!=1{return Err(Error::Conflict)}
                }
                "member"|"subscriber" => {
                    if tx.execute("INSERT INTO wifi_members(customer,kind)
                        SELECT id,?2 FROM customers WHERE id=?1 AND NOT EXISTS(SELECT 1 FROM infrastructure WHERE customer=?1)
                        ON CONFLICT(customer) DO UPDATE SET kind=excluded.kind WHERE kind!=excluded.kind",params![id,kind])?!=1{return Err(Error::Conflict)}
                }
                _=>return Err(Error::Invalid),
            }
            format!("WiFi profile: {kind} · {reason}")
        }
        Operation::Speed { down, up } => {
            if !crate::pricing::speeds_valid(down, up) {
                return Err(Error::Invalid);
            }
            if !tx.query_row(
                "SELECT remaining>0 FROM customers WHERE id=?1",
                [&id],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(Error::Conflict);
            }
            tx.execute("DELETE FROM pass_speed WHERE customer=?1", [&id])?;
            crate::pricing::cap_speed(&tx, &id, down, up)?;
            format!("Session cap: {down}/{up} kbit/s (0 = inherit) · {reason}")
        }
        Operation::Expiry { hours } => {
            if !(0..=8760).contains(&hours) {
                return Err(Error::Invalid);
            }
            let deadline = if hours == 0 {
                0
            } else {
                n.checked_add(hours * 3600000).ok_or(Error::Invalid)?
            };
            if tx.execute("UPDATE customers SET deadline_ms=?2 WHERE id=?1 AND remaining>0 AND deadline_ms!=?2",params![id,deadline])?!=1{return Err(Error::Conflict)}
            format!("Session expiry set to {deadline} ms (0 = none) · {reason}")
        }
        Operation::Allowance { cap } => {
            if !(0..=100).contains(&cap) {
                return Err(Error::Invalid);
            }
            if tx.execute("UPDATE customers SET cap=?2 WHERE id=?1 AND remaining>0 AND cap!=?2 AND (?2=0 OR pauses<=?2)",params![id,cap])?!=1{return Err(Error::Conflict)}
            format!("Session pause cap: {cap} (0 = inherit) · {reason}")
        }
        Operation::Points { delta, expected } => {
            if delta == 0 || !(-100000..=100000).contains(&delta) {
                return Err(Error::Invalid);
            }
            let current = pricing::balance(&tx, &id)?;
            if current != expected || current.checked_add(delta).is_none_or(|total| total < 0) {
                return Err(Error::Conflict);
            }
            tx.execute("INSERT INTO rewards(customer,at,kind,points,minutes) VALUES(?1,?2,'Correction',?3,0)",params![id,n,delta])?;
            format!("Points {delta:+} · balance {} · {reason}", current + delta)
        }
        Operation::Topup { mode } => {
            match mode.as_str(){
                "strict"=>{if tx.execute("DELETE FROM topup_terms WHERE customer=?1",[&id])?!=1{return Err(Error::Conflict)}}
                "extend"|"latest"=>{if tx.execute("INSERT INTO topup_terms(customer,mode) VALUES(?1,?2) ON CONFLICT(customer) DO UPDATE SET mode=excluded.mode WHERE mode!=excluded.mode",params![id,mode])?!=1{return Err(Error::Conflict)}}
                _=>return Err(Error::Invalid)
            }
            format!("Top-up validity policy: {mode} · {reason}")
        }
        Operation::Markap => {
            if tx.execute("INSERT OR IGNORE INTO infrastructure(customer) SELECT customer FROM device_links WHERE customer=?1 AND NOT EXISTS(SELECT 1 FROM wifi_members WHERE customer=?1)", [&id])? != 1 {
                return Err(Error::Conflict);
            }
            format!("Marked access point · {reason}")
        }
        Operation::Unmarkap => {
            if tx.execute("DELETE FROM infrastructure WHERE customer=?1", [&id])? != 1 {
                return Err(Error::Conflict);
            }
            format!("Removed access point label · {reason}")
        }
        Operation::Forget => {
            let cutoff = n - 86400000;
            if tx.execute("UPDATE customers SET alias='' WHERE id=?1 AND remaining=0 AND max(seen,created_at,checkpoint)<?2
              AND NOT EXISTS(SELECT 1 FROM wifi_members WHERE customer=?1)
              AND NOT EXISTS(SELECT 1 FROM infrastructure WHERE customer=?1)
              AND NOT EXISTS(SELECT 1 FROM restrictions WHERE customer=?1)
              AND NOT EXISTS(SELECT 1 FROM device_links WHERE customer=?1 AND changed>=?2)
              AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=?1 AND (closed IS NULL OR closed>=?2))
              AND NOT EXISTS(SELECT 1 FROM batches WHERE customer=?1 AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))
              AND NOT EXISTS(SELECT 1 FROM rewards WHERE customer=?1 GROUP BY customer HAVING sum(points)>0)",params![id,cutoff])?!=1{return Err(Error::Conflict)}
            tx.execute("DELETE FROM topup_terms WHERE customer=?1", [&id])?;
            tx.execute("DELETE FROM device_links WHERE customer=?1", [&id])?;
            format!("Removed inactive device link · {reason}")
        }
        Operation::Ban => {
            tx.execute("INSERT INTO restrictions VALUES(?1,(SELECT mac FROM device_links WHERE customer=?1),?2,?3)",params![id,n,reason])?;
            tx.execute(
                "UPDATE customers SET paused=(remaining>0) WHERE id=?1",
                [&id],
            )?;
            format!("Banned · {reason}")
        }
        Operation::Unban => {
            if tx.execute("DELETE FROM restrictions WHERE customer=?1", [&id])? != 1 {
                return Err(Error::Conflict);
            }
            format!("Unblocked · {reason}")
        }
    };
    tx.execute(
        "UPDATE customers SET revision=revision+1 WHERE id=?1",
        [&id],
    )?;
    shop::log(&tx, n, "Owner", &detail, Some(&id))?;
    tx.commit()?;
    Ok(())
}

#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
pub fn qualify(db: &mut Connection, reopened: bool) {
    use Operation::*;
    if !reopened {
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0),('c',0)")
            .unwrap();
        observe(db, "a", "192.0.2.11", "02:00:00:00:00:11", 1).unwrap();
        observe(db, "a", "192.0.2.11", "02:00:00:00:00:11", 2).unwrap();
        observe(db, "a", "192.0.2.12", "02:00:00:00:00:12", 3).unwrap();
        manage(db, 4, 1, 2, "correction", Adjust { minutes: 30 }).unwrap();
        manage(db, 5, 2, 0, "correction", Adjust { minutes: 20 }).unwrap();
        assert_eq!(
            manage(db, 6, 1, 3, "invalid", Adjust { minutes: -31 }),
            Err(Error::Conflict)
        );
        assert_eq!(
            manage(
                db,
                7,
                1,
                3,
                "stale",
                Merge {
                    target: 2,
                    destination_revision: 0
                }
            ),
            Err(Error::Conflict)
        );
        manage(
            db,
            8,
            2,
            1,
            "consolidate",
            Merge {
                target: 1,
                destination_revision: 3,
            },
        )
        .unwrap();
        assert_eq!(
            manage(
                db,
                9,
                2,
                1,
                "retry",
                Merge {
                    target: 1,
                    destination_revision: 3
                }
            ),
            Err(Error::Conflict)
        );
        manage(db, 10, 1, 4, "correct", Adjust { minutes: -5 }).unwrap();
        manage(db, 11, 1, 5, "suspend", Ban).unwrap();
    } else {
        assert_eq!(allowed(db, "a"), Err(Error::Banned));
        assert_eq!(
            observe(db, "a", "192.0.2.13", "02:00:00:00:00:13", 20),
            Err(Error::Banned)
        );
        assert_eq!(
            observe(db, "c", "192.0.2.12", "02:00:00:00:00:12", 21),
            Err(Error::Banned)
        );
        assert_eq!(
            ledger::apply(
                db,
                "a",
                ledger::Command {
                    request: random_id(),
                    action: ledger::Action::Reserve
                },
                22
            ),
            Err(Error::Banned)
        );
        manage(db, 23, 1, 6, "resolved", Unban).unwrap();
        observe(db, "c", "192.0.2.12", "02:00:00:00:00:12", 24).unwrap();
        let value = ledger::view(db, "a", 25).unwrap();
        assert_eq!(value["remaining_ms"], 2700000);
        assert_eq!(value["paused"], true);
        for id in ["b", "c"] {
            assert_eq!(ledger::view(db, id, 25).unwrap()["remaining_ms"], 0);
        }
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM audit WHERE detail LIKE 'Merged%'",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            2
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn access_point_label_is_inventory_only() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute("INSERT INTO customers(id,checkpoint) VALUES('a',0)", [])
            .unwrap();
        assert!(manage(&mut db, 1, 1, 0, "Office", Operation::Markap).is_err());
        observe(&mut db, "a", "192.0.2.10", "02:00:00:00:00:10", 2).unwrap();
        manage(&mut db, 3, 1, 1, "Office", Operation::Markap).unwrap();
        ledger::initialize(&mut db, 4).unwrap();
        let tagged = |db: &Connection| {
            db.query_row("SELECT EXISTS(SELECT 1 FROM infrastructure)", [], |r| {
                r.get::<_, bool>(0)
            })
            .unwrap()
        };
        assert!(tagged(&db));
        assert!(manage(&mut db, 5, 1, 1, "Stale", Operation::Unmarkap).is_err());
        manage(&mut db, 6, 1, 2, "Retired", Operation::Unmarkap).unwrap();
        assert!(!tagged(&db));
        manage(&mut db, 7, 1, 3, "Lobby", Operation::Markap).unwrap();
        observe(&mut db, "a", "192.0.2.11", "02:00:00:00:00:10", 8).unwrap();
        assert!(tagged(&db));
        observe(&mut db, "a", "192.0.2.11", "02:00:00:00:00:11", 9).unwrap();
        assert!(!tagged(&db));
        assert_eq!(
            db.query_row("SELECT remaining FROM customers", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn billed_days_exclude_holds_restarts_pauses_and_unspent_time() {
        let mut db = Connection::open_in_memory().unwrap();
        let midnight = 57600000;
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused) VALUES('a',57540000,180000,0),('b',57540000,180000,1)").unwrap();
        ledger::checkpoint(&db, midnight + 10000).unwrap();
        network::set_hold(&mut db, true, midnight + 20000).unwrap();
        network::set_hold(&mut db, false, midnight + 50000).unwrap();
        ledger::initialize(&mut db, midnight + 80000).unwrap();
        ledger::checkpoint(&db, midnight + 300000).unwrap();
        assert_eq!(
            grants(&db, 1, midnight + 300000).unwrap()["used_ms"],
            json!([0, 0, 0, 0, 0, 60000, 120000])
        );
        assert_eq!(
            grants(&db, 2, midnight + 300000).unwrap()["used_ms"],
            json!(vec![0; 7])
        );
    }
    #[test]
    fn grant_windows_use_manila_midnight_and_exclude_other_devices() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch(
            "INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0);
        INSERT INTO vouchers(digest,minutes,issued,expires,used,customer) VALUES
        ('x',10,0,100000000,57599999,'a'),('y',20,0,100000000,57600000,'a'),
        ('z',30,0,100000000,57600000,'b')",
        )
        .unwrap();
        let a = grants(&db, 1, 57600000).unwrap();
        assert_eq!(a["daily"], json!([0, 0, 0, 0, 0, 600, 1200]));
        assert_eq!(a["recent"][0]["source"], "Voucher");
        assert_eq!(
            grants(&db, 1, 57600000 + 7 * 86400000).unwrap()["recent"],
            json!([])
        );
    }
    #[test]
    fn profile_and_session_overrides_are_independent() {
        use Operation::*;
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused,pauses) VALUES('a',0,7200000,1,2)").unwrap();
        manage(
            &mut db,
            1,
            1,
            0,
            "Account",
            Membership {
                kind: "subscriber".into(),
            },
        )
        .unwrap();
        assert!(manage(&mut db, 2, 1, 0, "Stale", Expiry { hours: 1 }).is_err());
        assert!(manage(&mut db, 2, 1, 1, "Invalid", Allowance { cap: 1 }).is_err());
        assert!(manage(&mut db, 3, 1, 1, "Bad rate", Speed { down: 100, up: 0 }).is_err());
        manage(&mut db, 3, 1, 1, "New cap", Allowance { cap: 4 }).unwrap();
        manage(&mut db, 4, 1, 2, "One hour", Expiry { hours: 1 }).unwrap();
        ledger::initialize(&mut db, 5).unwrap();
        assert_eq!(
            db.query_row("SELECT cap,deadline_ms,remaining FROM customers", [], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .unwrap(),
            (4, 3600004, 7200000)
        );
        ledger::expire(&db, 3600004).unwrap();
        assert_eq!(db.query_row("SELECT remaining FROM customers JOIN wifi_members ON customer=id WHERE kind='subscriber'",[],|r|r.get::<_,i64>(0)).unwrap(),0);
        assert!(manage(&mut db, 3600005, 1, 4, "No time", Expiry { hours: 2 }).is_err());
        manage(
            &mut db,
            3600006,
            1,
            4,
            "Remove",
            Membership {
                kind: "guest".into(),
            },
        )
        .unwrap();
    }
    #[test]
    fn points_and_topups_preserve_accounting() {
        use Operation::*;
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused,deadline_ms) VALUES('a',0,7200000,1,3600000)").unwrap();
        manage(
            &mut db,
            1,
            1,
            0,
            "Missing award",
            Points {
                delta: 20,
                expected: 0,
            },
        )
        .unwrap();
        assert!(
            manage(
                &mut db,
                2,
                1,
                1,
                "Stale",
                Points {
                    delta: 10,
                    expected: 0
                }
            )
            .is_err()
        );
        assert!(
            manage(
                &mut db,
                2,
                1,
                1,
                "Too much",
                Points {
                    delta: -21,
                    expected: 20
                }
            )
            .is_err()
        );
        manage(
            &mut db,
            3,
            1,
            1,
            "Corrected",
            Points {
                delta: -10,
                expected: 20,
            },
        )
        .unwrap();
        assert_eq!(pricing::balance(&db, "a").unwrap(), 10);
        assert_eq!(pricing::topup_deadline(&db, "a", 10, 2).unwrap(), 3600000);
        manage(
            &mut db,
            4,
            1,
            2,
            "Renew",
            Topup {
                mode: "latest".into(),
            },
        )
        .unwrap();
        assert_eq!(pricing::topup_deadline(&db, "a", 10, 2).unwrap(), 7200010);
        manage(
            &mut db,
            5,
            1,
            3,
            "Stack",
            Topup {
                mode: "extend".into(),
            },
        )
        .unwrap();
        ledger::initialize(&mut db, 6).unwrap();
        assert_eq!(pricing::topup_deadline(&db, "a", 10, 2).unwrap(), 10800000);
        assert_eq!(pricing::topup_deadline(&db, "a", 10, 0).unwrap(), 3600000);
        db.execute_batch("INSERT INTO vouchers(id,digest,minutes,issued,expires,validity) VALUES(1,'test',15,0,500,2)").unwrap();
        business::grant(&db, "a", 1, 10).unwrap();
        assert_eq!(
            db.query_row("SELECT deadline_ms FROM customers", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            10800000
        );
        assert_eq!(
            db.query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn customer_cycle() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        qualify(&mut db, false);
        ledger::initialize(&mut db, 19).unwrap();
        qualify(&mut db, true);
    }
    #[test]
    fn protected_during_payment() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0)")
            .unwrap();
        ledger::apply(
            &mut db,
            "a",
            ledger::Command {
                request: random_id(),
                action: ledger::Action::Reserve,
            },
            1,
        )
        .unwrap();
        assert_eq!(
            manage(&mut db, 2, 1, 0, "active", Operation::Ban),
            Err(Error::Conflict)
        );
        assert_eq!(
            manage(&mut db, 2, 1, 0, " ", Operation::Adjust { minutes: 1 }),
            Err(Error::Invalid)
        );
    }
}
