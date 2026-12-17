use super::*;
use rand::Rng;
use rusqlite::params;
use serde::Deserialize;

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Terms {
    pub down: u32,
    pub up: u32,
    pub starts: i64,
    pub mb: i64,
    pub validity: i64,
    pub cap: i64,
    pub penalty: i64,
    pub points: i64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rewards {
    cost: i64,
    minutes: i64,
    wheel: i64,
    threshold: i64,
    small: i64,
    big: i64,
    odds: i64,
    version: i64,
}

pub fn configure(db: &Connection, p: Rewards) -> Result<()> {
    if !(1..=100000).contains(&p.cost)
        || !(1..=1440).contains(&p.minutes)
        || !(0..=1).contains(&p.wheel)
        || !(1..=100000).contains(&p.threshold)
        || !(1..=1440).contains(&p.small)
        || !(p.small..=1440).contains(&p.big)
        || !(1..=99).contains(&p.odds)
    {
        return Err(Error::Invalid);
    }
    if db.execute("UPDATE reward_policy SET cost=?1,minutes=?2,wheel=?3,threshold=?4,small=?5,big=?6,odds=?7,version=version+1 WHERE version=?8",params![p.cost,p.minutes,p.wheel,p.threshold,p.small,p.big,p.odds,p.version])?!=1{return Err(Error::Conflict)}
    Ok(())
}
pub fn policy(db: &Connection) -> Result<Value> {
    Ok(db.query_row("SELECT cost,minutes,wheel,threshold,small,big,odds,version FROM reward_policy",[],|r|Ok(json!({"cost":r.get::<_,i64>(0)?,"minutes":r.get::<_,i64>(1)?,"wheel":r.get::<_,i64>(2)?,"threshold":r.get::<_,i64>(3)?,"small":r.get::<_,i64>(4)?,"big":r.get::<_,i64>(5)?,"odds":r.get::<_,i64>(6)?,"version":r.get::<_,i64>(7)?})))?)
}
fn day(now: i64) -> i64 {
    (now + 28800000).div_euclid(86400000)
}
pub(crate) fn balance(db: &Connection, id: &str) -> Result<i64> {
    Ok(db.query_row(
        "SELECT coalesce(sum(points),0) FROM rewards r JOIN reward_station m ON m.reward=r.id WHERE customer=?1 AND m.station=(SELECT station FROM customers WHERE id=?1)",
        [id],
        |r| r.get(0),
    )?)
}
pub fn history(db: &Connection, id: Option<&str>) -> Result<Value> {
    let mut q=db.prepare("SELECT at,kind,points,minutes,client,m.station FROM rewards JOIN bandwidth USING(customer) JOIN reward_station m ON m.reward=rewards.id WHERE ?1 IS NULL OR (customer=?1 AND m.station=(SELECT station FROM customers WHERE id=?1)) ORDER BY rewards.id DESC LIMIT 30")?;
    let rows=q.query_map([id],|r|Ok(json!({"station":r.get::<_,i64>(5)?,"at":r.get::<_,i64>(0)?,"kind":r.get::<_,String>(1)?,"points":r.get::<_,i64>(2)?,"minutes":r.get::<_,i64>(3)?,"client":r.get::<_,i64>(4)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(rows))
}
pub fn info(db: &Connection, id: &str, now: i64) -> Result<Value> {
    let mut p = policy(db)?;
    p["balance"] = json!(balance(db, id)?);
    p["spun"] = json!(db.query_row(
        "SELECT EXISTS(SELECT 1 FROM rewards WHERE customer=?1 AND day=?2)",
        params![id, day(now)],
        |r| r.get::<_, bool>(0)
    )?);
    p["history"] = history(db, Some(id))?;
    Ok(p)
}
pub fn claim(db: &Connection, id: &str, now: i64, spin: bool, version: i64) -> Result<Value> {
    let p = policy(db)?;
    if p["version"] != version {
        return Err(Error::Conflict);
    }
    let get = |key: &str| p[key].as_i64().unwrap_or(0);
    let points = balance(db, id)?;
    let (kind, change, minutes) = if spin {
        if get("wheel") != 1 || points < get("threshold") {
            return Err(Error::Conflict);
        }
        let win = rand::thread_rng().gen_range(0..100i64) < get("odds");
        ("Spin", 0, get(if win { "big" } else { "small" }))
    } else {
        if points < get("cost") {
            return Err(Error::Conflict);
        }
        ("Redeem", -get("cost"), get("minutes"))
    };
    ledger::checkpoint(db, now)?;
    if db.query_row("SELECT EXISTS(SELECT 1 FROM leases WHERE customer=?1 AND closed IS NULL) OR EXISTS(SELECT 1 FROM customers WHERE id=?1 AND (quota>0 OR deadline_ms>0))",[id],|r|r.get::<_,bool>(0))?{return Err(Error::Conflict)}
    if db.execute("INSERT INTO rewards(customer,at,kind,points,minutes,day) VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(customer,day) DO NOTHING",params![id,now,kind,change,minutes,spin.then(||day(now))])?!=1{return Err(Error::Conflict)}
    db.execute("UPDATE customers SET pauses=CASE WHEN remaining=0 THEN 0 ELSE pauses END,remaining=remaining+?2*60000,checkpoint=?3,seen=?3,revision=revision+1 WHERE id=?1",params![id,minutes,now])?;
    ledger::time_entry(db, id, now, kind, minutes)?;
    shop::log(
        db,
        now,
        "Rewards",
        &format!("{kind}: +{minutes} min, {change} points"),
        Some(id),
    )?;
    Ok(json!({"seconds":minutes*60,"kind":kind}))
}

pub fn topup_deadline(db: &Connection, id: &str, now: i64, hours: i64) -> Result<i64> {
    let (old,mode):(i64,String)=db.query_row("SELECT deadline_ms,coalesce((SELECT mode FROM topup_terms WHERE customer=c.id),'strict') FROM customers c WHERE id=?1",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
    if hours == 0 {
        return Ok(old);
    }
    let duration = hours.checked_mul(3600000).ok_or(Error::Invalid)?;
    let next = now.checked_add(duration).ok_or(Error::Invalid)?;
    if old == 0 {
        return Ok(next);
    }
    match mode.as_str() {
        "latest" => Ok(old.max(next)),
        "extend" => old
            .checked_add(duration)
            .filter(|v| *v <= 4102444800000)
            .ok_or(Error::Invalid),
        _ => Ok(old.min(next)),
    }
}

pub fn speeds_valid(down: u32, up: u32) -> bool {
    [down, up]
        .into_iter()
        .all(|v| v == 0 || (128..=100000).contains(&v))
}
pub fn effective(db: &Connection, id: &str) -> Result<(u32, u32)> {
    Ok(db.query_row("SELECT min(b.down,coalesce(nullif(s.down,0),b.down)),min(b.up,coalesce(nullif(s.up,0),b.up)) FROM bandwidth b LEFT JOIN pass_speed s USING(customer) WHERE b.customer=?1",[id],|r|Ok((r.get(0)?,r.get(1)?)))?)
}
pub fn cap_speed(db: &Connection, id: &str, down: u32, up: u32) -> Result<()> {
    if down == 0 && up == 0 {
        return Ok(());
    }
    if !speeds_valid(down, up) {
        return Err(Error::Invalid);
    }
    db.execute(
        "INSERT INTO pass_speed VALUES(?1,?2,?3) ON CONFLICT(customer) DO UPDATE SET
 down=CASE WHEN down=0 OR (excluded.down>0 AND excluded.down<down) THEN excluded.down ELSE down END,
 up=CASE WHEN up=0 OR (excluded.up>0 AND excluded.up<up) THEN excluded.up ELSE up END",
        params![id, down, up],
    )?;
    Ok(())
}
pub fn settle(db: &Connection, id: &str, lease: &str, now: i64) -> Result<()> {
    let (down,up)=db.query_row("SELECT coalesce(min(nullif(s.down,0)),0),coalesce(min(nullif(s.up,0)),0) FROM batches b JOIN deposit_speed s USING(event) WHERE b.spent_on=?1",[lease],|r|Ok((r.get(0)?,r.get(1)?)))?;
    cap_speed(db, id, down, up)?;
    let (mb,hours,cap,penalty,points):(i64,i64,i64,i64,i64)=db.query_row("SELECT sum(mb),coalesce(min(nullif(validity,0)),0),coalesce(min(nullif(cap,0)),0),max(penalty),sum(points) FROM batches WHERE spent_on=?1",[lease],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?)))?;
    let deadline = topup_deadline(db, id, now, hours)?;
    db.execute("UPDATE customers SET quota=quota+?2*1000000, deadline_ms=?3, cap=CASE WHEN cap=0 OR (?4>0 AND ?4<cap) THEN ?4 ELSE cap END, penalty=max(penalty,?5) WHERE id=?1",params![id,mb,deadline,cap,penalty])?;
    if points > 0 {
        db.execute(
            "INSERT INTO rewards(customer,at,kind,points,minutes) VALUES(?1,?2,'Purchase',?3,0)",
            params![id, now, points],
        )?;
    }
    Ok(())
}
pub fn expire(db: &Connection, now: i64) -> Result<usize> {
    Ok(db.execute("UPDATE customers SET remaining=0,paused=0,revision=revision+1 WHERE deadline_ms>0 AND deadline_ms<=?1",[now])?)
}
pub fn transfer(db: &Connection, from: &str, to: &str) -> Result<()> {
    db.execute(
        "INSERT INTO pass_speed SELECT ?2,down,up FROM pass_speed WHERE customer=?1",
        params![from, to],
    )?;
    db.execute("UPDATE customers SET (quota,deadline_ms,cap,penalty)=(SELECT quota,deadline_ms,cap,penalty FROM customers WHERE id=?1) WHERE id=?2",params![from,to])?;
    Ok(())
}
#[cfg(any(feature = "net-lab", test))]
pub fn debit(db: &Connection, id: &str, bytes: i64) -> Result<()> {
    if bytes > 0 {
        db.execute("UPDATE customers SET quota=max(0,quota-?2),remaining=CASE WHEN quota<=?2 THEN 0 ELSE remaining END,paused=CASE WHEN quota<=?2 THEN 0 ELSE paused END,revision=revision+(quota<=?2) WHERE id=?1 AND quota>0",params![id,bytes])?;
    }
    Ok(())
}

#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
pub fn qualify(db: &mut Connection, reboot: bool) {
    use ledger::{Action::*, Command};
    let apply = |db: &mut Connection, action, n| {
        ledger::apply(
            db,
            "test",
            Command {
                action,
                request: random_id(),
            },
            n,
        )
    };
    if reboot {
        assert_eq!(balance(db, "test").unwrap(), 10);
        assert_eq!(apply(db, Spin { version: 1 }, 5000), Err(Error::Conflict));
        assert_eq!(history(db, None).unwrap().as_array().unwrap().len(), 3);
        assert_eq!(
            db.query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            1
        );
        return;
    }
    db.execute("INSERT INTO customers(id,checkpoint) VALUES('test',0)", [])
        .unwrap();
    shop::update(
        db,
        1,
        shop::Edit::Rate {
            pulses: 1,
            minutes: 10,
            hours: 1,
            version: 0,
            bonus: 5,
            terms: Terms {
                down: 0,
                up: 0,
                starts: 1000,
                mb: 2,
                validity: 1,
                penalty: 30,
                cap: 1,
                points: 20,
            },
        },
    )
    .unwrap();
    assert_eq!(shop::rates(db, 999).unwrap()[0]["bonus"], 0);
    assert_eq!(shop::rates(db, 1000).unwrap()[0]["bonus"], 5);
    assert_eq!(shop::rates(db, 3601000).unwrap()[0]["bonus"], 0);
    let lease = apply(db, Reserve, 1000).unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_owned();
    ledger::accept(
        db,
        ledger::Burst {
            lease: lease.clone(),
            pulses: 1,
            event: random_id(),
        },
        1100,
        "simulator",
    )
    .unwrap();
    assert_eq!(balance(db, "test").unwrap(), 0);
    let request = random_id();
    for _ in 0..2 {
        let result = ledger::apply(
            db,
            "test",
            Command {
                request: request.clone(),
                action: Finish {
                    lease: lease.clone(),
                },
            },
            1200,
        )
        .unwrap();
        assert_eq!(result["seconds"], 900);
    }
    assert_eq!(balance(db, "test").unwrap(), 20);
    apply(db, Pause { revision: 1 }, 2200).unwrap();
    assert_eq!(
        ledger::view(db, "test", 2300).unwrap()["remaining_ms"],
        869000
    );
    apply(db, Resume { revision: 2 }, 2400).unwrap();
    assert_eq!(apply(db, Pause { revision: 3 }, 2500), Err(Error::Conflict));
    assert_eq!(apply(db, Reward { version: 0 }, 2600), Err(Error::Conflict));
    debit(db, "test", 750000).unwrap();
    assert_eq!(ledger::view(db, "test", 2700).unwrap()["quota"], 1250000);
    debit(db, "test", 1250000).unwrap();
    assert_eq!(ledger::view(db, "test", 2800).unwrap()["remaining_ms"], 0);
    assert_eq!(apply(db, Spin { version: 0 }, 2900), Err(Error::Conflict));
    let request = random_id();
    for _ in 0..2 {
        assert_eq!(
            ledger::apply(
                db,
                "test",
                Command {
                    request: request.clone(),
                    action: Reward { version: 0 }
                },
                3000
            )
            .unwrap()["seconds"],
            900
        );
    }
    configure(
        db,
        Rewards {
            cost: 10,
            minutes: 15,
            wheel: 1,
            threshold: 10,
            small: 1,
            big: 5,
            odds: 10,
            version: 0,
        },
    )
    .unwrap();
    let prize = apply(db, Spin { version: 1 }, 3500).unwrap();
    assert!(matches!(prize["seconds"].as_i64(), Some(60 | 300)));
    assert_eq!(apply(db, Spin { version: 1 }, 3600), Err(Error::Conflict));
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pricing_cycle() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        qualify(&mut db, false);
        ledger::initialize(&mut db, 4000).unwrap();
        qualify(&mut db, true);
    }
    #[test]
    fn validity_runs_during_pause_and_hold() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,remaining,paused,checkpoint,deadline_ms,quota) VALUES('a',10000,1,0,5000,50); UPDATE link SET held=1;").unwrap();
        assert_eq!(expire(&db, 4999).unwrap(), 0);
        assert_eq!(expire(&db, 5000).unwrap(), 1);
        assert_eq!(ledger::view(&db, "a", 5001).unwrap()["quota"], 0);
    }
}
