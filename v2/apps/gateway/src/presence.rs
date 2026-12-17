use super::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    version: i64,
    absent: i64,
    idle: i64,
    resume: bool,
}
pub fn read(db: &Connection) -> Result<Policy> {
    Ok(db.query_row(
        "SELECT version,absent,idle,resume FROM connection_rules",
        [],
        |r| {
            Ok(Policy {
                version: r.get(0)?,
                absent: r.get(1)?,
                idle: r.get(2)?,
                resume: r.get(3)?,
            })
        },
    )?)
}
pub fn save(db: &mut Connection, n: i64, p: Policy) -> Result<()> {
    if [p.absent, p.idle]
        .into_iter()
        .any(|v| v != 0 && !(30..=86400).contains(&v))
        || p.absent == 0 && p.resume
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    if tx.execute("UPDATE connection_rules SET version=version+1,absent=?1,idle=?2,resume=?3 WHERE version=?4",params![p.absent,p.idle,p.resume,p.version])?!=1{return Err(Error::Conflict)}
    if !p.resume {
        tx.execute("DELETE FROM departure_pause", [])?;
    }
    shop::log(
        &tx,
        n,
        "Owner",
        &format!(
            "Departure {}s, traffic idle {}s, resume {}",
            p.absent, p.idle, p.resume
        ),
        None,
    )?;
    tx.commit()?;
    Ok(())
}
#[cfg(any(feature = "net-lab", test))]
type Observation = (i64, Option<(u8, i64)>, i64);
#[cfg(any(feature = "net-lab", test))]
#[derive(Default, Clone)]
pub struct Watch {
    version: i64,
    last: i64,
    timers: std::collections::BTreeMap<String, Observation>,
}
#[cfg(any(feature = "net-lab", test))]
impl Watch {
    pub fn tick(
        &mut self,
        db: &mut Connection,
        net: &network::Network,
        n: i64,
        first: u8,
        meters: Option<&[i64]>,
    ) -> Result<bool> {
        let p = read(db)?;
        if p.version != self.version || n < self.last || n - self.last > 10000 {
            self.timers.clear()
        }
        self.version = p.version;
        self.last = n;
        if (p.idle == 0 && p.absent == 0) || network::held(db)? {
            self.timers.clear();
            return Ok(false);
        }
        let mut q=db.prepare("SELECT c.id,c.revision,c.paused FROM customers c JOIN device_links d ON d.customer=c.id
 LEFT JOIN departure_pause a ON a.customer=c.id AND a.revision=c.revision
 WHERE c.remaining>0 AND (c.deadline_ms=0 OR c.deadline_ms>?1) AND (c.paused=0 OR a.customer IS NOT NULL)
 AND NOT EXISTS(SELECT 1 FROM restrictions WHERE customer=c.id OR mac=d.mac)
 AND NOT EXISTS(SELECT 1 FROM leases WHERE customer=c.id AND closed IS NULL)")?;
        let rows = q
            .query_map([n], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, bool>(2)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        drop(q);
        let mut actions = Vec::new();
        let mut next = std::collections::BTreeMap::new();
        for (id, revision, paused) in rows {
            let ip = net
                .bindings
                .iter()
                .find_map(|(&ip, who)| (who == &id && net.leases.contains(&ip)).then_some(ip));
            if paused {
                if p.resume && ip.is_some() {
                    actions.push((id, true, false));
                }
                continue;
            }
            let (delay, reading) = match ip {
                Some(ip) if p.idle > 0 => {
                    let Some(value) =
                        meters.and_then(|m| m.get(usize::from(ip.checked_sub(first)?)))
                    else {
                        continue;
                    };
                    (p.idle, Some((ip, *value)))
                }
                None if p.absent > 0 => (p.absent, None),
                _ => continue,
            };
            let since = self
                .timers
                .get(&id)
                .filter(|(rev, prior, _)| *rev == revision && *prior == reading)
                .map_or(n, |v| v.2);
            if n - since >= delay * 1000 {
                actions.push((id, false, reading.is_none()))
            } else {
                next.insert(id, (revision, reading, since));
            }
        }
        self.timers = next;
        if actions.is_empty() {
            return Ok(false);
        }
        let tx = db.transaction()?;
        ledger::checkpoint(&tx, n)?;
        let mut changed = false;
        for (id, resume, missing) in actions {
            if tx.execute("UPDATE customers SET paused=?1,revision=revision+1,checkpoint=?2 WHERE id=?3 AND remaining>0 AND paused=?4",params![!resume,n,id,resume])?==0{continue}
            if !resume && missing && p.resume {
                tx.execute("INSERT OR REPLACE INTO departure_pause SELECT id,revision FROM customers WHERE id=?1",[&id])?;
            }
            let event = if resume {
                "Automatic resume: lease restored"
            } else if missing {
                "Auto-pause: lease lost"
            } else {
                "Auto-pause: no metered traffic"
            };
            shop::log(&tx, n, "Gateway", event, Some(&id))?;
            changed = true;
        }
        tx.commit()?;
        Ok(changed)
    }
}

#[test]
fn departure_and_meter_boundaries_are_independent() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint,remaining,paused) VALUES('a',0,300000,0),('b',0,300000,1);
 INSERT INTO device_links VALUES('a','02:00:00:00:00:02','10.0.0.20',0),('b','02:00:00:00:00:03','10.0.0.21',0);").unwrap();
    let p = Policy {
        version: 0,
        absent: 30,
        idle: 30,
        resume: true,
    };
    save(&mut db, 0, p).unwrap();
    assert_eq!(save(&mut db, 0, p), Err(Error::Conflict));
    let mut net = network::Network::default();
    let mut w = Watch::default();
    for n in (0..30000).step_by(5000) {
        assert!(!w.tick(&mut db, &net, n, 20, None).unwrap());
    }
    assert!(w.tick(&mut db, &net, 30000, 20, None).unwrap());
    assert_eq!(
        ledger::view(&db, "a", 35000).unwrap()["remaining_ms"],
        270000
    );
    net.bindings.insert(20, "a".into());
    net.bindings.insert(21, "b".into());
    net.leases = vec![20, 21];
    assert!(w.tick(&mut db, &net, 35000, 20, None).unwrap());
    assert_eq!(ledger::view(&db, "b", 35000).unwrap()["paused"], true);
    for n in (40000..80000).step_by(5000) {
        assert!(!w.tick(&mut db, &net, n, 20, Some(&[n])).unwrap());
    }
    for n in (80000..110000).step_by(5000) {
        assert!(!w.tick(&mut db, &net, n, 20, Some(&[12])).unwrap());
    }
    assert!(!w.tick(&mut db, &net, 110000, 20, None).unwrap());
    for n in (115000..145000).step_by(5000) {
        assert!(!w.tick(&mut db, &net, n, 20, Some(&[12])).unwrap());
    }
    assert!(w.tick(&mut db, &net, 145000, 20, Some(&[12])).unwrap());
    assert!(!w.tick(&mut db, &net, 150000, 20, Some(&[13])).unwrap());
    assert_eq!(ledger::view(&db, "a", 150000).unwrap()["paused"], true);
}
