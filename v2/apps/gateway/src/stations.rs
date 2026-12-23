//! Station inventory and operator-controlled simulator. Paired readers use scoped tokens.
use super::*;
use rusqlite::params;
use serde::Deserialize;

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub struct LocalRate {
    pub pulses: i64,
    pub minutes: Option<i64>,
    pub points: Option<i64>,
    pub note: String,
}
pub fn overrides(db: &Connection, station: i64) -> Result<Vec<LocalRate>> {
    let mut q = db.prepare(
        "SELECT pulses,minutes,points,note FROM local_rates WHERE station=?1 ORDER BY pulses",
    )?;
    Ok(q.query_map([station], |r| {
        Ok(LocalRate {
            pulses: r.get(0)?,
            minutes: r.get(1)?,
            points: r.get(2)?,
            note: r.get(3)?,
        })
    })?
    .collect::<rusqlite::Result<Vec<_>>>()?)
}
#[derive(Deserialize, serde::Serialize, Default, Clone)]
#[serde(deny_unknown_fields)]
pub struct Details {
    revision: i64,
    description: String,
    vlan: Option<i64>,
    brand: String,
    accent: String,
    notice: String,
}
fn details(db: &Connection, station: i64) -> Result<Details> {
    use rusqlite::OptionalExtension;
    Ok(db.query_row("SELECT revision,description,vlan,brand,accent,notice FROM station_details WHERE station=?1",[station],|r|Ok(Details{
        revision:r.get(0)?,description:r.get(1)?,vlan:r.get(2)?,brand:r.get(3)?,accent:r.get(4)?,notice:r.get(5)?
    })).optional()?.unwrap_or_default())
}
pub fn theme(db: &Connection, station: i64, p: &mut controls::Policy) -> Result<()> {
    let d = details(db, station)?;
    if !d.brand.is_empty() {
        p.brand = d.brand
    }
    if !d.accent.is_empty() {
        p.accent = d.accent
    }
    if !d.notice.is_empty() {
        p.notice = d.notice
    }
    Ok(())
}
pub fn pulse_map(db: &Connection, station: i64) -> Result<reader::Mapping> {
    use rusqlite::OptionalExtension;
    let counts = db
        .query_row(
            "SELECT one,five,ten FROM satellite_maps WHERE station=?1",
            [station],
            |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?]),
        )
        .optional()?
        .unwrap_or([1, 5, 10]);
    Ok(reader::Mapping {
        version: rate_version(db, station)?,
        counts,
    })
}
fn rate_version(db: &Connection, station: i64) -> Result<i64> {
    Ok(db.query_row(
        "SELECT coalesce((SELECT revision FROM station_rate_version WHERE station=?1),0)",
        [station],
        |r| r.get(0),
    )?)
}
fn register(db: &Connection, station: i64) -> Result<Value> {
    let (seller, location, revision, total, last): (String, String, i64, i64, i64) = db.query_row(
        "SELECT coalesce(p.seller,''),coalesce(p.location,''),coalesce(p.revision,0),
         coalesce((SELECT sum(cents) FROM batches WHERE station=s.id),0),
         coalesce((SELECT max(cumulative) FROM station_collections WHERE station=s.id),0)
         FROM stations s LEFT JOIN station_profiles p ON p.station=s.id WHERE s.id=?1",
        [station],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;
    if last > total {
        return Err(Error::Conflict);
    }
    let mut q=db.prepare("SELECT id,at,cents,seller,location,note FROM station_collections WHERE station=?1 ORDER BY cumulative DESC LIMIT 10")?;
    let history=q.query_map([station],|r|Ok(json!({"id":r.get::<_,i64>(0)?,"at":r.get::<_,i64>(1)?,"cents":r.get::<_,i64>(2)?,"seller":r.get::<_,String>(3)?,"location":r.get::<_,String>(4)?,"note":r.get::<_,String>(5)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(
        json!({"seller":seller,"location":location,"revision":revision,"total":total,"collected":last,"cash":total-last,"history":history}),
    )
}
fn label(s: &str) -> Result<&str> {
    let v = s.trim();
    if v.is_empty() || v.chars().count() > 64 || v.chars().any(char::is_control) {
        return Err(Error::Invalid);
    }
    Ok(v)
}
pub fn main_only(db: &mut Connection, now: i64) -> Result<()> {
    let tx = db.transaction()?;
    tx.execute("UPDATE stations SET enabled=(id=1) WHERE enabled<>(id=1)", [])?;
    tx.execute("UPDATE leases SET closed=?1,outcome='saved' WHERE station<>1 AND closed IS NULL", [now])?;
    // Move only unspent deposits. Receipts, completed sales and balances stay intact.
    tx.execute("UPDATE batches SET station=1 WHERE station<>1 AND spent_on IS NULL
        AND event NOT IN (SELECT event FROM deposit_voids)", [])?;
    tx.execute("UPDATE customers SET station=1, revision=revision+1 WHERE station<>1", [])?;
    tx.commit()?;
    Ok(())
}

pub fn selected(db: &Connection, id: &str) -> Result<i64> {
    Ok(
        db.query_row("SELECT station FROM customers WHERE id=?1", [id], |r| {
            r.get(0)
        })?,
    )
}

pub fn list(db: &Connection, admin: bool) -> Result<Value> {
    inventory(
        db,
        admin,
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as i64,
    )
}
pub fn inventory(db: &Connection, admin: bool, now: i64) -> Result<Value> {
    let mut q=db.prepare("SELECT s.id,s.name,s.enabled,l.id,s.share,s.multiplier,s.reader_hash IS NOT NULL,s.heartbeat FROM stations s LEFT JOIN leases l ON l.station=s.id AND l.closed IS NULL WHERE (s.enabled OR ?1) AND (s.id=1 OR NOT ?2) AND s.id NOT IN (SELECT station FROM retired_stations) ORDER BY s.id")?;
    let rows=q.query_map([admin,crate::setup::on_appliance()],|r|{
 let station:i64=r.get(0)?;
 let lease:Option<String>=r.get(3)?;
 let mut row=json!({"id":station,"name":r.get::<_,String>(1)?,"busy":lease.is_some()});
 let paired:bool=r.get(6)?;
 let beat:i64=r.get(7)?;
 row["offline"]=json!(paired&&(beat==0||beat<now-15000||beat>now));
 row["remote"]=json!(paired);
 if admin{
 let (sales,cents):(i64,i64)=db.query_row("SELECT count(*),coalesce(sum(cents),0) FROM receipts WHERE station=?1",[station],|v|Ok((v.get(0)?,v.get(1)?)))?;
 let pending:i64=db.query_row("SELECT coalesce(sum(cents),0) FROM batches WHERE station=?1 AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids)",[station],|v|v.get(0))?;
 row["faces"]=db.query_row("SELECT json_group_object(channel,pesos) FROM coin_faces WHERE enabled=1",[],|r|r.get::<_,String>(0)).map(|v|serde_json::from_str::<Value>(&v).unwrap_or_default())?;
 row["enabled"]=json!(r.get::<_,bool>(2)?);
 row["lease"]=json!(lease);
 row["cents"]=json!(cents);
 row["sales"]=json!(sales);
 row["share"]=json!(r.get::<_,i64>(4)?);
 row["multiplier"]=json!(r.get::<_,i64>(5)?);
 if let Some(found)=rusqlite::OptionalExtension::optional(db.query_row("SELECT board,firmware,port,substr(digest,1,24) FROM reader_invites WHERE station=?1 AND expires BETWEEN ?2 AND ?2+300000 AND board IS NOT NULL",params![station,now],|v|Ok(json!({"board":v.get::<_,String>(0)?,"firmware":v.get::<_,String>(1)?,"port":v.get::<_,String>(2)?,"fingerprint":v.get::<_,String>(3)?}))))?{row["discovery"]=found;}
 row["paired"]=json!(r.get::<_,bool>(6)?);
 row["heartbeat"]=json!(r.get::<_,i64>(7)?);
 row["commission"]=json!(db.query_row("SELECT coalesce(sum(commission),0) FROM receipts WHERE station=?1",[station],|r|r.get::<_,i64>(0))?);
 row["pending"]=json!(pending);
 }
 Ok(row)
 })?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut rows = rows;
    if admin {
        for row in &mut rows {
            let station = row["id"].as_i64().ok_or(Error::Internal)?;
            if station > 1 {
                use rusqlite::OptionalExtension;
                row["counts"] = json!(pulse_map(db, station)?.counts);
                row["hardware"]=db.query_row("SELECT board,interface,firmware,uptime,observed FROM satellite_info WHERE station=?1",[station],|r|Ok(json!({"board":r.get::<_,String>(0)?,"interface":r.get::<_,String>(1)?,"firmware":r.get::<_,String>(2)?,"uptime":r.get::<_,i64>(3)?,"observed":r.get::<_,i64>(4)?}))).optional()?.unwrap_or(Value::Null);
            }
            row["details"] = json!(details(db, station)?);
            row["register"] = register(db, station)?;
            row["overrides"] = json!(overrides(db, station)?);
            row["rate_revision"] = json!(rate_version(db, station)?);
        }
    }
    Ok(json!(rows))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Edit {
    Details {
        station: i64,
        name: String,
        settings: Details,
    },
    Rates {
        station: i64,
        revision: i64,
        counts: Option<[u32; 3]>,
        tiers: Vec<LocalRate>,
    },
    Profile {
        station: i64,
        revision: i64,
        seller: String,
        location: String,
    },
    Collect {
        station: i64,
        revision: i64,
        expected: i64,
        total: i64,
        note: String,
    },
    Create {
        name: String,
    },
    Retire {
        station: i64,
    },
    Toggle {
        station: i64,
        enabled: bool,
    },
    Pulse {
        station: i64,
        lease: String,
        event: String,
        pulses: i64,
    },
}
pub fn edit(db: &mut Connection, now: i64, e: Edit) -> Result<Value> {
    if let Edit::Pulse {
        station,
        lease,
        event,
        pulses,
    } = e
    {
        if station <= 1
            || db.query_row(
                "SELECT EXISTS(SELECT 1 FROM stations WHERE id=?1 AND reader_hash IS NOT NULL)",
                [station],
                |r| r.get::<_, bool>(0),
            )?
        {
            return Err(Error::Invalid);
        }
        return ledger::station_burst(
            db,
            ledger::Burst {
                event,
                lease,
                pulses,
            },
            now,
            "simulator",
            station,
        );
    }
    let tx = db.transaction()?;
    let detail = match e {
        Edit::Details {
            station,
            name,
            settings: d,
        } => {
            let name = label(&name)?;
            if name.chars().count() > 32
                || d.description.chars().count() > 120
                || d.brand.chars().count() > 24
                || d.notice.chars().count() > 120
                || d.description
                    .chars()
                    .chain(d.brand.chars())
                    .chain(d.notice.chars())
                    .any(char::is_control)
                || d.vlan.is_some_and(|v| v == 15 || !(2..=4094).contains(&v))
                || (!d.accent.is_empty()
                    && (d.accent.len() != 7
                        || !d.accent.starts_with('#')
                        || !d.accent[1..].bytes().all(|v| v.is_ascii_hexdigit())))
            {
                return Err(Error::Invalid);
            }
            if details(&tx,station)?.revision!=d.revision
              || tx.prepare("SELECT 1 FROM station_details WHERE station<>?1 AND vlan=?2")?.exists(params![station,d.vlan])?
              || tx.execute("UPDATE stations SET name=?2 WHERE id=?1 AND NOT EXISTS(SELECT 1 FROM stations WHERE id<>?1 AND name=?2 COLLATE NOCASE) AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL)",params![station,name])?!=1{return Err(Error::Conflict)}
            tx.execute("INSERT INTO station_details VALUES(?1,1,?2,?3,?4,?5,?6)
              ON CONFLICT(station) DO UPDATE SET revision=revision+1,description=excluded.description,vlan=excluded.vlan,
              brand=excluded.brand,accent=excluded.accent,notice=excluded.notice",params![station,d.description.trim(),d.vlan,d.brand.trim(),d.accent,d.notice.trim()])?;
            format!(
                "Station #{station} · {name} · VLAN reservation {:?} · updated portal settings",
                d.vlan
            )
        }
        Edit::Rates {
            station,
            revision,
            tiers,
            counts,
        } => {
            if tiers.len() > 3
                || station < 1
                || !tx
                    .prepare("SELECT 1 FROM stations WHERE id=?1")?
                    .exists([station])?
            {
                return Err(Error::Invalid);
            }
            if rate_version(&tx, station)? != revision
                || tx
                    .prepare("SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL")?
                    .exists([station])?
            {
                return Err(Error::Conflict);
            }
            if let Some(counts) = counts {
                if station <= 1 {
                    return Err(Error::Invalid);
                }
                reader::Mapping {
                    version: revision,
                    counts,
                }
                .validate()?;
                tx.execute("INSERT INTO satellite_maps VALUES(?1,?2,?3,?4) ON CONFLICT(station) DO UPDATE SET one=excluded.one,five=excluded.five,ten=excluded.ten",params![station,counts[0],counts[1],counts[2]])?;
            }
            tx.execute("DELETE FROM local_rates WHERE station=?1", [station])?;
            let mut used = Vec::new();
            for t in tiers {
                if !matches!(t.pulses, 1 | 5 | 10)
                    || used.contains(&t.pulses)
                    || t.minutes.is_some_and(|v| !(1..=10080).contains(&v))
                    || t.points.is_some_and(|v| !(0..=100000).contains(&v))
                    || t.note.chars().count() > 64
                    || t.note.chars().any(char::is_control)
                {
                    return Err(Error::Invalid);
                }
                used.push(t.pulses);
                if t.minutes.is_some() || t.points.is_some() || !t.note.trim().is_empty() {
                    tx.execute(
                        "INSERT INTO local_rates VALUES(?1,?2,?3,?4,?5)",
                        params![station, t.pulses, t.minutes, t.points, t.note.trim()],
                    )?;
                }
            }
            tx.execute("INSERT INTO station_rate_version VALUES(?1,1) ON CONFLICT(station) DO UPDATE SET revision=revision+1",[station])?;
            format!(
                "Station #{station} · rate overrides revision {}",
                revision + 1
            )
        }
        Edit::Profile {
            station,
            revision,
            seller,
            location,
        } => {
            let seller = label(&seller)?;
            let location = label(&location)?;
            let current = register(&tx, station)?;
            if current["revision"] != revision
                || (revision > 0 && current["cash"] != 0)
                || tx
                    .prepare("SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL")?
                    .exists([station])?
            {
                return Err(Error::Conflict);
            }
            tx.execute("INSERT INTO station_profiles VALUES(?1,?2,?3,1) ON CONFLICT(station) DO UPDATE SET seller=excluded.seller,location=excluded.location,revision=revision+1",params![station,seller,location])?;
            format!("Station #{station} · {seller} · {location}")
        }
        Edit::Collect {
            station,
            revision,
            expected,
            total,
            note,
        } => {
            let note = label(&note)?;
            let current = register(&tx, station)?;
            if expected <= 0
                || current["revision"] != revision
                || current["cash"] != expected
                || current["total"] != total
                || tx
                    .prepare("SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL")?
                    .exists([station])?
            {
                return Err(Error::Conflict);
            }
            let seller = current["seller"].as_str().ok_or(Error::Internal)?;
            let location = current["location"].as_str().ok_or(Error::Internal)?;
            tx.execute("INSERT INTO station_collections(station,seller,location,at,cents,cumulative,note) VALUES(?1,?2,?3,?4,?5,?6,?7)",params![station,seller,location,now,expected,total,note])?;
            format!(
                "Collection #{} · station #{station} · {expected} cents · {note}",
                tx.last_insert_rowid()
            )
        }
        Edit::Create { name } => {
            let name = name.trim();
            if name.is_empty() || name.chars().count() > 32 || name.chars().any(char::is_control) {
                return Err(Error::Invalid);
            }
            if tx.execute("INSERT INTO stations(name) SELECT ?1 WHERE (SELECT count(*) FROM stations WHERE id NOT IN (SELECT station FROM retired_stations))<16 AND NOT EXISTS(SELECT 1 FROM stations WHERE name=?1 COLLATE NOCASE)",[name])?!=1{return Err(Error::Conflict)}
            format!("Added simulated station #{}", tx.last_insert_rowid())
        }
        Edit::Retire { station } => {
            if station <= 1 || register(&tx, station)?["cash"] != 0 {
                return Err(Error::Conflict);
            }
            if tx.execute("INSERT INTO retired_stations SELECT id,?2 FROM stations WHERE id=?1 AND NOT enabled AND reader_hash IS NULL
              AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL)
              AND NOT EXISTS(SELECT 1 FROM vouchers WHERE station=?1 AND revoked IS NULL AND expires>?2)
              ON CONFLICT DO NOTHING",params![station,now])?!=1{return Err(Error::Conflict)}
            tx.execute("DELETE FROM reader_invites WHERE station=?1", [station])?;
            tx.execute(
                "UPDATE station_details SET vlan=NULL WHERE station=?1",
                [station],
            )?;
            format!("Retired station #{station}, retained accounting history")
        }
        Edit::Toggle { station, enabled } => {
            if station <= 1 {
                return Err(Error::Invalid);
            }
            if tx.execute("UPDATE stations SET enabled=?2 WHERE id=?1 AND id NOT IN (SELECT station FROM retired_stations) AND enabled<>?2 AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL) AND NOT EXISTS(SELECT 1 FROM batches WHERE station=?1 AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))",params![station,enabled])?!=1{return Err(Error::Conflict)}
            if !enabled {
                tx.execute(
                    "UPDATE customers SET station=1,revision=revision+1 WHERE station=?1",
                    [station],
                )?;
            }
            format!("Station #{station} enabled: {enabled}")
        }
        Edit::Pulse { .. } => unreachable!(),
    };
    shop::log(&tx, now, "Owner", &detail, None)?;
    tx.commit()?;
    Ok(json!({"ok":true}))
}
pub async fn manage(
    State(a): State<App>,
    h: HeaderMap,
    Json(e): Json<Edit>,
) -> Result<Json<Value>> {
    let owner = auth::identity(&h, ADMIN_COOKIE)?;
    let result = a
        .run(move |s, n| {
            auth::authorized(&s.db, &owner, n)?;
            edit(&mut s.db, n, e)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(result))
}

#[test]
fn collection_is_not_a_sale_or_a_wallet_debit() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let profile = |revision| Edit::Profile {
        station: 1,
        revision,
        seller: format!("Owner {revision}"),
        location: "Lobby".into(),
    };
    edit(&mut db, 1, profile(0)).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0);
      INSERT INTO leases(id,station,customer,started,deadline,closed,outcome) VALUES('l',1,'a',0,100,2,'saved');
      INSERT INTO batches(event,lease,customer,station,pulses,cents,seconds,created,source) VALUES('b','l','a',1,5,500,3600,1,'simulator')").unwrap();
    assert!(edit(&mut db, 3, profile(1)).is_err());
    let collect = |total| Edit::Collect {
        station: 1,
        revision: 1,
        total,
        expected: 500,
        note: "Shift close".into(),
    };
    assert!(edit(&mut db, 3, collect(100)).is_err());
    edit(&mut db, 4, collect(500)).unwrap();
    assert!(edit(&mut db, 4, collect(500)).is_err());
    edit(&mut db, 5, profile(1)).unwrap();
    ledger::initialize(&mut db, 6).unwrap();
    let state = inventory(&db, true, 7).unwrap();
    assert_eq!(state[0]["register"]["cash"], 0);
    assert_eq!(state[0]["register"]["history"][0]["seller"], "Owner 0");
    assert_eq!(state[0]["pending"], 500);
    assert_eq!(state[0]["sales"], 0);
    assert!(
        inventory(&db, false, 7).unwrap()[0]
            .get("register")
            .is_none()
    );
}

#[test]
fn main_vendo_upgrade_preserves_deposits_and_time_across_reboots() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO stations(id,name) VALUES(2,'Remote');
        INSERT INTO customers(id,checkpoint,station,remaining) VALUES('a',0,2,90000);
        INSERT INTO leases(id,station,customer,started,deadline) VALUES('l',2,'a',1,30000);
        INSERT INTO batches(event,lease,customer,station,pulses,cents,seconds,created,source)
            VALUES('b','l','a',2,5,500,3600,1,'simulator')").unwrap();
    for n in [10, 20] {
        main_only(&mut db, n).unwrap();
        assert_eq!(selected(&db, "a").unwrap(), 1);
        assert!(db.query_row("SELECT remaining=90000 AND revision=1 FROM customers WHERE id='a'", [], |r| r.get::<_,bool>(0)).unwrap());
        assert!(db.query_row("SELECT sum(cents)=500 AND sum(seconds)=3600 FROM batches WHERE station=1 AND spent_on IS NULL", [], |r| r.get::<_,bool>(0)).unwrap());
        assert!(db.query_row("SELECT count(*)=1 AND min(id)=1 FROM stations WHERE enabled", [], |r| r.get::<_,bool>(0)).unwrap());
    }
}

#[test]
fn advertised_station_terms_match_credited_time() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch(
        "INSERT INTO stations(id,name,multiplier) VALUES(2,'North',150);
        INSERT INTO customers(id,checkpoint,station) VALUES('a',0,2);
        UPDATE tariffs SET bonus=5,until_ms=1000 WHERE pulses=1",
    )
    .unwrap();
    let rates = |revision| Edit::Rates {
        station: 2,
        revision,
        counts: None,
        tiers: vec![LocalRate {
            pulses: 1,
            minutes: Some(21),
            points: Some(7),
            note: "Promo".into(),
        }],
    };
    edit(&mut db, 1, rates(0)).unwrap();
    assert!(edit(&mut db, 2, rates(0)).is_err());
    let row = &business::rates(&db, 2, 4).unwrap()[0];
    assert_eq!(row["minutes"], 31);
    assert_eq!(row["bonus"], 8);
    assert_eq!(row["points"], 7);
    assert_eq!(business::rates(&db, 1, 4).unwrap()[0]["minutes"], 15);
    db.execute_batch(
        "INSERT INTO leases(id,station,customer,started,deadline) VALUES('l',2,'a',4,20000)",
    )
    .unwrap();
    assert!(edit(&mut db, 5, rates(1)).is_err());
    ledger::station_burst(
        &mut db,
        ledger::Burst {
            lease: "l".into(),
            event: random_id(),
            pulses: 1,
        },
        1100,
        "simulator",
        2,
    )
    .unwrap();
    db.execute_batch("UPDATE leases SET closed=1200,outcome='saved'")
        .unwrap();
    edit(
        &mut db,
        1300,
        Edit::Rates {
            station: 2,
            revision: 1,
            counts: None,
            tiers: vec![],
        },
    )
    .unwrap();
    assert_eq!(
        db.query_row("SELECT seconds,points FROM batches", [], |r| Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, i64>(1)?
        )))
        .unwrap(),
        (39 * 60, 7)
    );
    assert_eq!(business::rates(&db, 2, 1301).unwrap()[0]["minutes"], 22);
}

#[test]
fn station_theme_and_vlan_reservations_are_isolated() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO stations(id,name) VALUES(2,'Shop');INSERT INTO customers(id,checkpoint,station) VALUES('a',0,2),('b',0,1)").unwrap();
    let set = |station, revision, vlan, brand: &str| Edit::Details {
        station,
        name: format!("Unit {station}"),
        settings: Details {
            revision,
            vlan,
            description: "Owner only".into(),
            brand: brand.into(),
            ..Details::default()
        },
    };
    assert!(edit(&mut db, 1, set(2, 0, Some(15), "Reserved")).is_err());
    edit(&mut db, 2, set(2, 0, Some(200), "North")).unwrap();
    assert!(edit(&mut db, 3, set(1, 0, Some(200), "Conflict")).is_err());
    assert!(edit(&mut db, 4, set(2, 0, None, "Stale")).is_err());
    ledger::initialize(&mut db, 5).unwrap();
    let view = ledger::view(&db, "a", 6).unwrap();
    assert_eq!(view["brand"], "North");
    assert!(!view.to_string().contains("Owner only"));
    assert_ne!(ledger::view(&db, "b", 6).unwrap()["brand"], "North");
    edit(&mut db, 7, set(2, 1, None, "")).unwrap();
    edit(&mut db, 8, set(1, 0, Some(200), "South")).unwrap();
    assert_ne!(ledger::view(&db, "a", 9).unwrap()["brand"], "North");
}
