use crate::{Error, Result, network, random_id};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub fn initialize(db: &mut Connection, now: i64) -> Result<()> {
    db.execute_batch(
        "PRAGMA foreign_keys=ON; PRAGMA synchronous=EXTRA; PRAGMA busy_timeout=3000;",
    )?;
    let version: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    if version > 9
        || db.query_row("PRAGMA quick_check(1)", [], |r| r.get::<_, String>(0))? != "ok"
        || db.prepare("PRAGMA foreign_key_check")?.exists([])?
    {
        return Err(Error::Internal);
    }
    if version == 0 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/001_lab.sql"))?;
        tx.commit()?;
    }
    if version <= 1 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/002_network.sql"))?;
        tx.commit()?;
    }
    if version <= 2 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/003_shop.sql"))?;
        tx.commit()?;
    }
    if version <= 3 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/004_controls.sql"))?;
        tx.commit()?;
    }
    if version <= 4 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/005_stations.sql"))?;
        tx.commit()?;
    }
    if version <= 5 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/006_customers.sql"))?;
        tx.commit()?;
    }
    if version <= 6 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/007_pricing.sql"))?;
        tx.commit()?;
    }
    if version <= 7 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/008_operations.sql"))?;
        tx.commit()?;
    }
    if version <= 8 {
        let tx = db.transaction()?;
        tx.execute_batch(include_str!("../../../db/migrations/009_console.sql"))?;
        tx.commit()?;
    }
    crate::pricing::expire(db, now)?;
    let tx = db.transaction()?;
    tx.execute_batch("CREATE TEMP TABLE IF NOT EXISTS stopping(id INTEGER PRIMARY KEY);DELETE FROM stopping;CREATE TEMP TABLE IF NOT EXISTS link(held INTEGER NOT NULL);DELETE FROM link;INSERT INTO link VALUES(0);")?;
    // Additive migration: older schema-9 readers can still open the previous slot.
    tx.execute_batch(
        "CREATE TABLE IF NOT EXISTS gateway_versions(
        version TEXT PRIMARY KEY, first_seen_ms INTEGER NOT NULL) STRICT;",
    )?;
    tx.execute(
        "INSERT OR IGNORE INTO gateway_versions(version,first_seen_ms) VALUES(?1,?2)",
        rusqlite::params![env!("CARGO_PKG_VERSION"), now],
    )?;
    // Optional inventory metadata; older schema-9 gateways ignore these labels.
    tx.execute_batch("CREATE INDEX IF NOT EXISTS voucher_customer_time ON vouchers(customer,used);
    CREATE TABLE IF NOT EXISTS portal_studio(id INTEGER PRIMARY KEY CHECK(id=1),config TEXT NOT NULL) STRICT;
    INSERT OR IGNORE INTO portal_studio VALUES(1,'{\"slides\":[],\"sounds\":false}');
    CREATE TABLE IF NOT EXISTS station_rate_version(
        station INTEGER PRIMARY KEY REFERENCES stations(id),revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS local_rates(
        station INTEGER NOT NULL REFERENCES stations(id),pulses INTEGER NOT NULL REFERENCES tariffs(pulses),
        minutes INTEGER,points INTEGER,note TEXT NOT NULL,PRIMARY KEY(station,pulses)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS reader_plans(station INTEGER PRIMARY KEY REFERENCES stations(id),version INTEGER NOT NULL,profile TEXT NOT NULL,release TEXT) STRICT;
    CREATE TABLE IF NOT EXISTS network_themes(prefix TEXT PRIMARY KEY,version INTEGER NOT NULL,design TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS site_locale(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,language TEXT NOT NULL,currency TEXT NOT NULL,zone TEXT NOT NULL,hostname TEXT NOT NULL) STRICT;
    INSERT OR IGNORE INTO site_locale VALUES(1,0,'en','PHP','Asia/Manila','verizonx');
    CREATE TABLE IF NOT EXISTS coin_faces(channel INTEGER PRIMARY KEY REFERENCES tariffs(pulses),pesos INTEGER NOT NULL CHECK(pesos BETWEEN 1 AND 1000),enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),note TEXT NOT NULL) STRICT;
    CREATE UNIQUE INDEX IF NOT EXISTS active_faces ON coin_faces(pesos) WHERE enabled=1;
    INSERT INTO coin_faces SELECT pulses,pulses,1,'' FROM tariffs WHERE NOT EXISTS (SELECT 1 FROM coin_faces WHERE channel=tariffs.pulses);
    CREATE TABLE IF NOT EXISTS rate_speed(pulses INTEGER PRIMARY KEY REFERENCES tariffs(pulses),down INTEGER NOT NULL,up INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO rate_speed SELECT pulses,0,0 FROM tariffs;
    CREATE TABLE IF NOT EXISTS saved_speed(plan INTEGER REFERENCES price_sets(id) ON DELETE CASCADE,pulses INTEGER NOT NULL,down INTEGER NOT NULL,up INTEGER NOT NULL,PRIMARY KEY(plan,pulses)) STRICT;
    CREATE TABLE IF NOT EXISTS deposit_speed(event TEXT PRIMARY KEY REFERENCES batches(event) ON DELETE CASCADE,down INTEGER NOT NULL,up INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS voucher_speed(id INTEGER PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE,down INTEGER NOT NULL,up INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS pass_speed(customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,down INTEGER NOT NULL,up INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS pool_exempt(customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE) STRICT;
    CREATE TRIGGER IF NOT EXISTS clear_speed AFTER UPDATE OF remaining ON customers WHEN OLD.remaining>0 AND NEW.remaining=0 BEGIN DELETE FROM pass_speed WHERE customer=NEW.id; END;
    CREATE TABLE IF NOT EXISTS sale_terms(lease TEXT PRIMARY KEY REFERENCES receipts(lease) ON DELETE CASCADE,expiry INTEGER NOT NULL,balance INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS login_limits(id INTEGER PRIMARY KEY CHECK(id=1), failures INTEGER NOT NULL CHECK(failures BETWEEN 3 AND 5),seconds INTEGER NOT NULL CHECK(seconds BETWEEN 60 AND 900),revision INTEGER NOT NULL) STRICT;
 INSERT OR IGNORE INTO login_limits VALUES(1,5,60,0);
 CREATE TABLE IF NOT EXISTS operator_profiles(
 username TEXT PRIMARY KEY COLLATE NOCASE REFERENCES reporters(username) ON DELETE CASCADE,
 label TEXT NOT NULL, sales INTEGER NOT NULL CHECK(sales IN(0,1)), health INTEGER NOT NULL CHECK(health IN(0,1)),
 revision INTEGER NOT NULL CHECK(revision>=0),CHECK(sales+health>0)) STRICT;
 INSERT OR IGNORE INTO operator_profiles SELECT username,username,1,0,0 FROM reporters;
 CREATE TABLE IF NOT EXISTS reward_station(reward INTEGER PRIMARY KEY REFERENCES rewards(id) ON DELETE CASCADE,station INTEGER NOT NULL REFERENCES stations(id)) STRICT;
    INSERT INTO reward_station SELECT r.id,c.station FROM rewards r JOIN customers c ON c.id=r.customer WHERE NOT EXISTS(SELECT 1 FROM reward_station m WHERE m.reward=r.id);
    CREATE TRIGGER IF NOT EXISTS assign_reward_station AFTER INSERT ON rewards
    BEGIN INSERT INTO reward_station VALUES(NEW.id,(SELECT station FROM customers WHERE id=NEW.customer)); END;
    CREATE TABLE IF NOT EXISTS fixed_validity(voucher INTEGER PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE,deadline INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS deposit_voids(event TEXT PRIMARY KEY REFERENCES batches(event),at INTEGER NOT NULL,reason TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS lifecycle(id INTEGER PRIMARY KEY,customer TEXT NOT NULL REFERENCES customers(id),at INTEGER NOT NULL,station INTEGER NOT NULL,state TEXT NOT NULL,balance INTEGER NOT NULL,expiry INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS lifecycle_time ON lifecycle(at);
    CREATE TRIGGER IF NOT EXISTS session_transitions AFTER UPDATE OF paused,remaining ON customers
    WHEN OLD.remaining>0 AND (NEW.remaining=0 OR OLD.paused!=NEW.paused)
    BEGIN
      INSERT INTO lifecycle(customer,at,station,state,balance,expiry)
      VALUES(NEW.id,CAST(unixepoch('subsec')*1000 AS INTEGER),NEW.station,CASE WHEN NEW.remaining=0 THEN 'Ended' WHEN NEW.paused THEN 'Paused' ELSE 'Resumed' END,NEW.remaining,OLD.deadline_ms);
    END;
    CREATE TABLE IF NOT EXISTS voucher_capacity(voucher INTEGER PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE, seats INTEGER NOT NULL CHECK(seats BETWEEN 2 AND 16)) STRICT;
    CREATE TABLE IF NOT EXISTS extra_claims(voucher INTEGER NOT NULL REFERENCES voucher_capacity(voucher) ON DELETE CASCADE,token TEXT NOT NULL,customer TEXT REFERENCES customers(id) ON DELETE SET NULL,used INTEGER NOT NULL,expiry INTEGER NOT NULL,balance INTEGER NOT NULL,PRIMARY KEY(voucher,token)) STRICT;
    CREATE INDEX IF NOT EXISTS extra_customer ON extra_claims(customer,used);
    CREATE INDEX IF NOT EXISTS extra_time ON extra_claims(used);
    CREATE TABLE IF NOT EXISTS voucher_terms(voucher INTEGER PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE,expiry INTEGER NOT NULL,balance INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS time_entries(id INTEGER PRIMARY KEY,customer TEXT NOT NULL REFERENCES customers(id),at INTEGER NOT NULL,source TEXT NOT NULL,station INTEGER NOT NULL,seconds INTEGER NOT NULL,expiry INTEGER NOT NULL,balance INTEGER NOT NULL) STRICT;
    CREATE INDEX IF NOT EXISTS time_entry_day ON time_entries(at);
    CREATE TABLE IF NOT EXISTS satellite_maps(station INTEGER PRIMARY KEY REFERENCES stations(id),one INTEGER NOT NULL,five INTEGER NOT NULL,ten INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS satellite_info(station INTEGER PRIMARY KEY REFERENCES stations(id),board TEXT NOT NULL,interface TEXT NOT NULL,firmware TEXT NOT NULL,uptime INTEGER NOT NULL,observed INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS satellite_events(event TEXT PRIMARY KEY,raw INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS serial_config(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,port TEXT NOT NULL,baud INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO serial_config VALUES(1,0,'auto',300);
    CREATE TABLE IF NOT EXISTS serial_profile(id INTEGER PRIMARY KEY CHECK(id=1),promax INTEGER NOT NULL CHECK(promax IN(0,1))) STRICT;
    INSERT OR IGNORE INTO serial_profile VALUES(1,0);
    CREATE TABLE IF NOT EXISTS serial_gate(id INTEGER PRIMARY KEY CHECK(id=1),billing INTEGER NOT NULL,output TEXT NOT NULL,invert INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO serial_gate VALUES(1,0,'off',0);
    CREATE TABLE IF NOT EXISTS price_sets(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE COLLATE NOCASE) STRICT;
    CREATE TABLE IF NOT EXISTS saved_rates(plan INTEGER NOT NULL REFERENCES price_sets(id) ON DELETE CASCADE,pulses INTEGER NOT NULL,minutes INTEGER NOT NULL,mb INTEGER NOT NULL,validity INTEGER NOT NULL,cap INTEGER NOT NULL,penalty INTEGER NOT NULL,points INTEGER NOT NULL,PRIMARY KEY(plan,pulses)) STRICT;
    CREATE TABLE IF NOT EXISTS ticket_design(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,lines TEXT NOT NULL) STRICT;
    INSERT OR IGNORE INTO ticket_design VALUES(1,0,'[]');
    CREATE TABLE IF NOT EXISTS pulse_mapping(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,one INTEGER NOT NULL,five INTEGER NOT NULL,ten INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO pulse_mapping VALUES(1,0,1,5,10);
    CREATE TABLE IF NOT EXISTS portal_identity(id INTEGER PRIMARY KEY CHECK(id=1),config TEXT NOT NULL) STRICT;
    INSERT OR IGNORE INTO portal_identity VALUES(1,'{}');
    CREATE TABLE IF NOT EXISTS connection_rules(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL,absent INTEGER NOT NULL,idle INTEGER NOT NULL,resume INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO connection_rules VALUES(1,0,0,0,0);
    CREATE TABLE IF NOT EXISTS departure_pause(customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,revision INTEGER NOT NULL) STRICT;
    CREATE TRIGGER IF NOT EXISTS forget_departure AFTER UPDATE OF revision,paused ON customers WHEN NEW.revision<>OLD.revision OR NEW.paused=0
    BEGIN DELETE FROM departure_pause WHERE customer=NEW.id; END;
    CREATE TABLE IF NOT EXISTS station_switch(id INTEGER PRIMARY KEY CHECK(id=1),locked INTEGER NOT NULL CHECK(locked IN (0,1))) STRICT;
    INSERT OR IGNORE INTO station_switch VALUES(1,1);
    CREATE TABLE IF NOT EXISTS port_samples(name TEXT NOT NULL,at INTEGER NOT NULL,span INTEGER NOT NULL,rx INTEGER NOT NULL,tx INTEGER NOT NULL,PRIMARY KEY(name,at)) STRICT;
    CREATE TABLE IF NOT EXISTS billed_days(customer TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,day INTEGER NOT NULL,ms INTEGER NOT NULL CHECK(ms>=0),PRIMARY KEY(customer,day)) STRICT;
    CREATE TEMP TRIGGER IF NOT EXISTS billed_time AFTER UPDATE OF checkpoint ON main.customers
    WHEN OLD.paused=0 AND OLD.remaining>NEW.remaining AND NEW.checkpoint>OLD.checkpoint
     AND NEW.remaining=max(0,OLD.remaining-(NEW.checkpoint-OLD.checkpoint)) AND NOT (SELECT held FROM link)
    BEGIN
      INSERT INTO billed_days(customer,day,ms)
      SELECT NEW.id,day_start,min(day_start+86400000,NEW.checkpoint,OLD.checkpoint+OLD.remaining)-max(day_start,OLD.checkpoint)
      FROM (SELECT ((NEW.checkpoint+28800000)/86400000-column1)*86400000-28800000 AS day_start FROM (VALUES(0),(1),(2),(3),(4),(5),(6)))
      WHERE day_start<min(NEW.checkpoint,OLD.checkpoint+OLD.remaining) AND day_start+86400000>OLD.checkpoint
      ON CONFLICT(customer,day) DO UPDATE SET ms=billed_days.ms+excluded.ms;
      DELETE FROM billed_days WHERE customer=NEW.id AND day<((NEW.checkpoint+28800000)/86400000-6)*86400000-28800000;
    END;
    CREATE TABLE IF NOT EXISTS activity_retention(id INTEGER PRIMARY KEY CHECK(id=1), days INTEGER NOT NULL CHECK(days=0 OR days BETWEEN 7 AND 3650)) STRICT;
    INSERT OR IGNORE INTO activity_retention VALUES(1,0);
    CREATE TABLE IF NOT EXISTS cleared_devices(customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,at INTEGER NOT NULL) STRICT;
    CREATE TRIGGER IF NOT EXISTS reactivate_device AFTER UPDATE OF seen,remaining,alias ON customers
      WHEN NEW.seen>OLD.seen OR NEW.remaining>0 OR NEW.alias!=''
      BEGIN DELETE FROM cleared_devices WHERE customer=NEW.id; END;
    CREATE TABLE IF NOT EXISTS retired_stations(station INTEGER PRIMARY KEY REFERENCES stations(id), retired INTEGER NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS mcp_access(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,digest TEXT,sales INTEGER NOT NULL,health INTEGER NOT NULL,seen INTEGER NOT NULL) STRICT;
    INSERT OR IGNORE INTO mcp_access VALUES(1,0,NULL,0,0,0);
    CREATE TABLE IF NOT EXISTS reader_invites(
      station INTEGER PRIMARY KEY REFERENCES stations(id), expires INTEGER NOT NULL,
      digest TEXT UNIQUE NOT NULL, board TEXT, firmware TEXT, port TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS owner_recovery(id INTEGER PRIMARY KEY CHECK(id=1),digest TEXT NOT NULL) STRICT;
    CREATE TABLE IF NOT EXISTS owner_codes(
        digest TEXT PRIMARY KEY, pending_until INTEGER
    ) STRICT;
    CREATE INDEX IF NOT EXISTS audit_time_client ON audit(at,client);
    CREATE TABLE IF NOT EXISTS site_enrollment(
        site INTEGER PRIMARY KEY REFERENCES sites(id), pending TEXT UNIQUE,
        issued INTEGER NOT NULL, approved INTEGER
    ) STRICT;
    CREATE TABLE IF NOT EXISTS gateway_claims(
        site INTEGER PRIMARY KEY REFERENCES sites(id), requested INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS gateway_caps(
        site INTEGER PRIMARY KEY REFERENCES sites(id), revision INTEGER NOT NULL, down INTEGER NOT NULL, up INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS voucher_labels(
        voucher INTEGER PRIMARY KEY REFERENCES vouchers(id) ON DELETE CASCADE,
        pesos INTEGER NOT NULL CHECK(pesos BETWEEN 1 AND 100000)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS station_details(
        station INTEGER PRIMARY KEY REFERENCES stations(id),
        revision INTEGER NOT NULL,description TEXT NOT NULL,
        vlan INTEGER UNIQUE CHECK(vlan BETWEEN 2 AND 4094 AND vlan!=15),
        brand TEXT NOT NULL,accent TEXT NOT NULL,notice TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS station_profiles(
        station INTEGER PRIMARY KEY REFERENCES stations(id),
        seller TEXT NOT NULL, location TEXT NOT NULL,
        revision INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS station_collections(
        id INTEGER PRIMARY KEY, station INTEGER NOT NULL REFERENCES stations(id),
        seller TEXT NOT NULL, location TEXT NOT NULL, at INTEGER NOT NULL,
        cents INTEGER NOT NULL CHECK(cents>0), cumulative INTEGER NOT NULL,
        note TEXT NOT NULL, UNIQUE(station,cumulative)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS topup_terms(
        customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
        mode TEXT NOT NULL CHECK(mode IN ('latest','extend'))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS wifi_members (
        customer TEXT PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK(kind IN ('member','subscriber'))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS infrastructure (
        customer TEXT PRIMARY KEY REFERENCES device_links(customer) ON DELETE CASCADE
    ) STRICT;")?;
    crate::slot_policy::init(&tx)?;
    tx.execute("UPDATE stations SET heartbeat=0 WHERE heartbeat<>0", [])?;
    tx.execute("DELETE FROM logins", [])?;
    tx.execute(
        "UPDATE leases SET closed=?1,outcome='restart' WHERE closed IS NULL",
        [now],
    )?;
    // Keep confirmed batches unspent. No elapsed billing across a restart.
    tx.execute(
        "UPDATE customers SET checkpoint=?1 WHERE remaining>0",
        [now],
    )?;
    tx.commit()?;
    Ok(())
}

pub fn time_entry(db: &Connection, id: &str, n: i64, source: &str, minutes: i64) -> Result<()> {
    if minutes!=0 && db.execute("INSERT INTO time_entries(customer,at,source,station,seconds,expiry,balance) SELECT id,?2,?3,station,?4,deadline_ms,remaining FROM customers WHERE id=?1",params![id,n,source,minutes*60])?!=1{return Err(Error::Conflict)}
    Ok(())
}

pub fn checkpoint(db: &Connection, now: i64) -> Result<()> {
    crate::pricing::expire(db, now)?;
    if network::held(db)? {
        return Ok(());
    }
    db.execute(
        "UPDATE customers SET remaining=max(0,remaining-max(0,?1-checkpoint)),checkpoint=?1
                WHERE remaining>0 AND paused=0",
        [now],
    )?;
    Ok(())
}

pub fn expire(db: &Connection, now: i64) -> Result<usize> {
    Ok(crate::pricing::expire(db,now)? + db.execute("UPDATE leases SET closed=deadline,
       outcome=CASE WHEN EXISTS (SELECT 1 FROM batches WHERE lease=leases.id) THEN 'saved' ELSE 'empty' END
       WHERE closed IS NULL AND deadline<=?1",[now])?)
}

fn cooldown(db: &Connection, customer: &str, now: i64) -> Result<i64> {
    let until: i64 = db.query_row(
        "SELECT CASE WHEN count(*)>=(SELECT attempts FROM temp.slot_config) THEN max(closed)+(SELECT cooldown*1000 FROM temp.slot_config) ELSE 0 END
        FROM leases WHERE customer=?1 AND outcome='empty' AND closed>(SELECT max(closed) FROM leases WHERE customer=?1 AND outcome='empty')-(SELECT window_s*1000 FROM temp.slot_config)",
        [customer],
        |r| r.get(0),
    )?;
    Ok((until - now).max(0))
}

fn wallet(db: &Connection, id: &str) -> Result<(i64, i64)> {
    Ok(db.query_row(
        "SELECT coalesce(sum(cents),0),coalesce(sum(seconds),0)
        FROM batches WHERE customer=?1 AND station=(SELECT station FROM customers WHERE id=?1) AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids)",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?)
}

pub fn view(db: &Connection, id: &str, now: i64) -> Result<Value> {
    crate::customers::allowed(db, id)?;
    let (client,used):(i64,i64)=db.query_row("SELECT client,pauses FROM bandwidth JOIN customers ON customers.id=customer WHERE customer=?1",[id],|r|Ok((r.get(0)?,r.get(1)?))).optional()?.ok_or(Error::Unauthorized)?;
    let mut p = crate::controls::policy(db)?;
    let slot = crate::slot_policy::read(db)?;
    let (quota, expires, cap, penalty): (i64, i64, i64, i64) = db.query_row(
        "SELECT quota,deadline_ms,cap,penalty FROM customers WHERE id=?1",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let limit = if cap == 0 {
        p.limit
    } else if p.limit == 0 {
        cap
    } else {
        cap.min(p.limit)
    };
    let (remaining,paused,revision):(i64,bool,i64)=db.query_row(
        "SELECT max(0,remaining-CASE WHEN paused OR (SELECT held FROM link) THEN 0 ELSE max(0,?2-checkpoint) END),paused,revision FROM customers WHERE id=?1",
        params![id,now],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or(Error::Unauthorized)?;
    let station = crate::stations::selected(db, id)?;
    crate::controls::theme_for(db, network::prefix(), &mut p)?;
    crate::stations::theme(db, station, &mut p)?;
    let active = db
        .query_row(
            "SELECT id,customer,deadline,started FROM leases WHERE closed IS NULL AND station=?1",
            [station],
            |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            },
        )
        .optional()?;
    let busy = active.is_some();
    let own = active.filter(|a| a.1 == id);
    let (cents, seconds) = wallet(db, id)?;
    let (down, up) = crate::pricing::effective(db, id)?;
    let receipt=db.query_row("SELECT lease,cents,seconds FROM receipts WHERE customer=?1 ORDER BY created DESC,rowid DESC LIMIT 1",[id],
        |r|Ok(json!({"reference":r.get::<_,String>(0)?,"cents":r.get::<_,i64>(1)?,"seconds":r.get::<_,i64>(2)?}))).optional()?;
    Ok(
        json!({"down":down,"up":up,"station_lock":db.query_row("SELECT locked FROM station_switch",[],|r|r.get::<_,bool>(0))?,"station":station,"stations":crate::stations::inventory(db,false,now)?,"client":client,"quota":quota,"expires":expires,"penalty":penalty,"pause_limit":limit,"used":used,"rewards":crate::pricing::info(db,id,now)?,"automatic":slot.auto,"can_pause":remaining>=slot.low*1000&&p.manual&&(limit==0||used<limit)&&remaining>penalty*1000,"show_rates":p.show_rates,"show_coin":p.show_coin,"show_voucher":p.show_voucher,"brand":p.brand,"accent":p.accent,"notice":p.notice,"studio":p.studio,"identity":p.identity,"locale":crate::setup::locale(db)?,"rates":crate::business::rates(db,station,own.as_ref().map_or(now,|a|a.3))?,"held":network::held(db)?,"remaining_ms":remaining,"paused":paused,"revision":revision,"credit_cents":cents,
        "credit_seconds":seconds,"busy":busy&&own.is_none(),"lease":own.map(|(id,_,end,_)|json!({"id":id,"ms":end-now})),
        "cooldown_ms":cooldown(db,id,now)?,"receipt":receipt}),
    )
}

#[derive(Deserialize)]
pub struct Burst {
    pub event: String,
    pub lease: String,
    pub pulses: i64,
}

fn valid_id(id: &str) -> bool {
    (16..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}

#[cfg(test)]
pub fn burst(db: &mut Connection, b: Burst, now: i64) -> Result<Value> {
    accept(db, b, now, "simulator")
}
pub fn accept(db: &mut Connection, b: Burst, now: i64, source: &str) -> Result<Value> {
    station_burst(db, b, now, source, 1)
}
pub fn station_burst(
    db: &mut Connection,
    b: Burst,
    now: i64,
    source: &str,
    station: i64,
) -> Result<Value> {
    if !valid_id(&b.event) {
        return Err(Error::Invalid);
    }
    let mut b = b;
    let raw = b.pulses;
    let tx = db.transaction()?;
    let old = tx
        .query_row(
            "SELECT lease,coalesce((SELECT raw FROM satellite_events WHERE event=?1),pulses) FROM batches WHERE event=?1 AND station=?2",
            params![b.event, station],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
        )
        .optional()?;
    if let Some(old) = old {
        if old != (b.lease, b.pulses) {
            return Err(Error::Conflict);
        }
        return Ok(json!({"accepted":true,"replayed":true}));
    }
    // Preserve a single audit event for a 20-pulse coin on the existing tariff schema.
    let double = source=="serial" && station==1 && raw==20
        && crate::reader::promax_twenty(&tx)?;
    if double {
        b.pulses=10;
    } else if source == "remote" {
        b.pulses = crate::stations::pulse_map(&tx, station)?
            .decode(u32::try_from(raw).map_err(|_| Error::Invalid)?)?;
    } else if !matches!(b.pulses, 1 | 5 | 10) {
        return Err(Error::Invalid);
    }
    if network::held(&tx)? {
        return Err(Error::Outage);
    }
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM batches WHERE event=?1)",
        [&b.event],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(Error::Conflict);
    }
    let id:String=tx.query_row("SELECT customer FROM leases WHERE id=?1 AND station=?3 AND closed IS NULL AND deadline>?2 AND rate_version=1",
        params![b.lease,now,station],|r|r.get(0)).optional()?.ok_or(Error::Conflict)?;
    let face: i64 = tx
        .query_row(
            "SELECT pesos FROM coin_faces WHERE channel=?1 AND enabled=1",
            [b.pulses],
            |r| r.get(0),
        )
        .optional()?
        .ok_or(Error::Invalid)?;
    let seconds:i64=tx.query_row("SELECT max(1,(coalesce((SELECT o.minutes FROM local_rates o WHERE o.station=stations.id AND o.pulses=?1),minutes)+CASE WHEN starts<=started AND until_ms>started THEN bonus ELSE 0 END)*stations.multiplier/100)*60 FROM tariffs,leases JOIN stations ON stations.id=leases.station WHERE pulses=?1 AND leases.id=?2",params![b.pulses,b.lease],|r|r.get(0))?;
    let units=if double {2} else {1};
    let (face,seconds)=(face*units,seconds*units);
    crate::shop::log(&tx, now, source, &format!("Accepted PHP {face}"), Some(&id))?;
    tx.execute("INSERT INTO batches(event,lease,customer,station,pulses,cents,seconds,created,source) VALUES(?1,?2,?3,?8,?4,?9*100,?5,?6,?7)",
        params![b.event,b.lease,id,b.pulses,seconds,now,source,station,face])?;
    if double || source == "remote" {
        tx.execute(
            "INSERT INTO satellite_events VALUES(?1,?2)",
            params![b.event, raw],
        )?;
    }
    tx.execute("INSERT INTO deposit_speed SELECT ?1,down,up FROM rate_speed WHERE pulses=?2 AND (down>0 OR up>0)",params![b.event,b.pulses])?;
    tx.execute("UPDATE batches SET (mb,validity,cap,penalty,points)=(SELECT mb,validity,cap,penalty,coalesce((SELECT o.points FROM local_rates o WHERE o.station=batches.station AND o.pulses=?1),points) FROM tariffs WHERE pulses=?1) WHERE event=?2",params![b.pulses,b.event])?;
    if double {
        tx.execute("UPDATE batches SET mb=mb*2,points=points*2 WHERE event=?1",[&b.event])?;
    }
    tx.execute(
        "UPDATE leases SET deadline=min(started+120000,max(deadline,?2+(SELECT extension*1000 FROM temp.slot_config))) WHERE id=?1",
        params![b.lease, now],
    )?;
    tx.commit()?;
    Ok(json!({"accepted":true,"replayed":false}))
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Action {
    Spin { version: i64 },
    Reward { version: i64 },
    Reserve,
    Select { station: i64 },
    Redeem { code: String },
    Cancel { lease: String },
    Finish { lease: String },
    Pause { revision: i64 },
    Resume { revision: i64 },
}
#[derive(Deserialize)]
pub struct Command {
    pub request: String,
    #[serde(flatten)]
    pub action: Action,
}

pub fn apply(db: &mut Connection, id: &str, cmd: Command, now: i64) -> Result<Value> {
    apply_checked(db, id, cmd, now, || {})
}
pub(super) fn apply_checked(
    db: &mut Connection,
    id: &str,
    cmd: Command,
    now: i64,
    before_commit: impl FnOnce(),
) -> Result<Value> {
    crate::customers::allowed(db, id)?;
    if !valid_id(&cmd.request) {
        return Err(Error::Invalid);
    }
    let body = match &cmd.action {
        Action::Redeem { code } => format!(
            "redeem:{}",
            crate::auth::digest(&code.trim().to_ascii_uppercase())
        ),
        _ => serde_json::to_string(&cmd.action).map_err(|_| Error::Invalid)?,
    };
    let tx = db.transaction()?;
    if let Some((previous, result)) = tx
        .query_row(
            "SELECT body,result FROM commands WHERE customer=?1 AND request=?2",
            params![id, cmd.request],
            |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?
    {
        if previous != body {
            return Err(Error::Conflict);
        }
        return serde_json::from_str(&result).map_err(|_| Error::Internal);
    }
    if tx.prepare_cached("SELECT 1 FROM stopping")?.exists([])? {
        return Err(Error::Busy);
    }
    if network::held(&tx)? && !matches!(cmd.action, Action::Pause { .. } | Action::Cancel { .. }) {
        return Err(Error::Outage);
    }
    let result = match cmd.action {
        Action::Spin { version } => crate::pricing::claim(&tx, id, now, true, version)?,
        Action::Reward { version } => crate::pricing::claim(&tx, id, now, false, version)?,
        Action::Redeem { code } => {
            tx.execute("DELETE FROM failed_codes WHERE at<=?1", [now - 60000])?;
            let tries: i64 = tx.query_row(
                "SELECT count(*) FROM failed_codes WHERE customer=?1",
                [id],
                |r| r.get(0),
            )?;
            if tries >= 5 {
                return Err(Error::Limited);
            }
            let digest = crate::auth::digest(&code.trim().to_ascii_uppercase());
            let token = crate::auth::digest(&format!("{digest}:{id}"));
            // Only the last seat consumes the original voucher. Earlier seats have
            // separate receipts; the per-code token survives customer anonymization.
            let voucher=tx.query_row("SELECT id,minutes*60,coalesce((SELECT seats FROM voucher_capacity WHERE voucher=v.id),1)-(SELECT count(*) FROM extra_claims WHERE voucher=v.id) FROM vouchers v WHERE digest=?3 AND revoked IS NULL AND used IS NULL AND expires>?1 AND (station IS NULL OR station=(SELECT station FROM customers WHERE id=?2)) AND NOT EXISTS(SELECT 1 FROM extra_claims WHERE voucher=v.id AND token=?4)",params![now,id,digest,token],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,i64>(2)?))).optional()?;
            let Some((num, seconds, seats)) = voucher else {
                tx.execute("INSERT INTO failed_codes VALUES(?1,?2)", params![id, now])?;
                if tries == 4 {
                    crate::shop::log(&tx, now, "Portal", "Voucher throttle", Some(id))?;
                }
                tx.commit()?;
                return Err(Error::Voucher);
            };
            checkpoint(&tx, now)?;
            if tx.query_row("SELECT EXISTS(SELECT 1 FROM fixed_validity f JOIN customers c ON c.id=?2 WHERE voucher=?1 AND c.remaining>0 AND c.deadline_ms!=f.deadline)",params![num,id],|r|r.get::<_,bool>(0))?{return Err(Error::Conflict)}
            tx.execute("UPDATE customers SET pauses=CASE WHEN remaining=0 THEN 0 ELSE pauses END,seen=?3,remaining=remaining+?2*1000,checkpoint=?3,revision=revision+1 WHERE id=?1",params![id,seconds,now])?;
            crate::business::grant(&tx, id, num, now)?;
            if seats > 1 {
                tx.execute("INSERT INTO extra_claims SELECT ?1,?3,id,?4,deadline_ms,remaining FROM customers WHERE id=?2",params![num,id,token,now])?;
            } else {
                if seats!=1||tx.execute("UPDATE vouchers SET used=?1,customer=?2 WHERE id=?3 AND used IS NULL AND revoked IS NULL",params![now,id,num])?!=1{return Err(Error::Conflict)}
                tx.execute("INSERT INTO voucher_terms SELECT ?1,deadline_ms,remaining FROM customers WHERE id=?2",params![num,id])?;
            }
            crate::shop::log(
                &tx,
                now,
                "Portal",
                &format!("Redeemed voucher #{num} · {seconds} s"),
                Some(id),
            )?;
            json!({"seconds":seconds})
        }
        Action::Select { station } => {
            checkpoint(&tx, now)?;
            if tx.execute("UPDATE customers SET revision=revision+(station<>?2),station=?2 WHERE id=?1 AND (station=?2 OR remaining=0 OR NOT (SELECT locked FROM station_switch)) AND EXISTS(SELECT 1 FROM stations WHERE id=?2 AND enabled) AND NOT EXISTS(SELECT 1 FROM leases WHERE (customer=?1 OR station=?2) AND closed IS NULL)",params![id,station])?!=1{return Err(Error::Conflict)}
            json!({"station":station})
        }
        Action::Reserve => {
            let station = crate::stations::selected(&tx, id)?;
            if tx.query_row("SELECT reader_hash IS NOT NULL AND (heartbeat=0 OR heartbeat<?2 OR heartbeat>?3) FROM stations WHERE id=?1",params![station,now-15000,now],|r|r.get::<_,bool>(0))?{return Err(Error::Outage)}
            if cooldown(&tx, id, now)? > 0 {
                return Err(Error::Limited);
            }
            let open = tx
                .query_row(
                    "SELECT id,customer FROM leases WHERE station=?1 AND closed IS NULL",
                    [station],
                    |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)),
                )
                .optional()?;
            let lease = if let Some((lease, owner)) = open {
                if owner != id {
                    return Err(Error::Busy);
                }
                lease
            } else {
                let lease = random_id();
                tx.execute("INSERT INTO leases(id,station,customer,started,deadline) VALUES(?1,?4,?2,?3,?3+(SELECT first*1000 FROM temp.slot_config))",params![lease,id,now,station])?;
                lease
            };
            json!({"lease":lease})
        }
        Action::Cancel { lease } => {
            let n=tx.execute("UPDATE leases SET closed=?3,outcome=CASE WHEN EXISTS(SELECT 1 FROM batches WHERE lease=?1) THEN 'saved' ELSE 'empty' END
                WHERE id=?1 AND customer=?2 AND closed IS NULL AND deadline>?3",params![lease,id,now])?;
            if n != 1 {
                return Err(Error::Conflict);
            }
            json!({"cancelled":true})
        }
        Action::Finish { lease } => {
            let station = crate::stations::selected(&tx, id)?;
            let (cents, seconds) = wallet(&tx, id)?;
            if cents == 0 {
                return Err(Error::Conflict);
            }
            let n=tx.execute("UPDATE leases SET closed=?3,outcome='paid' WHERE id=?1 AND customer=?2 AND closed IS NULL AND deadline>?3 AND station=?4",
                params![lease,id,now,station])?;
            if n != 1 {
                return Err(Error::Conflict);
            }
            tx.execute("INSERT INTO receipts(lease,customer,station,cents,seconds,created) VALUES(?1,?2,?6,?3,?4,?5)",params![lease,id,cents,seconds,now,station])?;
            tx.execute("UPDATE receipts SET commission=cents*(SELECT share FROM stations WHERE id=?2)/100 WHERE lease=?1",params![lease,station])?;
            tx.execute("UPDATE batches SET spent_on=?1 WHERE customer=?2 AND station=?3 AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids)",params![lease,id,station])?;
            checkpoint(&tx, now)?;
            crate::pricing::settle(&tx, id, &lease, now)?;
            tx.execute("UPDATE customers SET pauses=CASE WHEN remaining=0 THEN 0 ELSE pauses END,seen=?3,remaining=remaining+?2*1000,checkpoint=?3,revision=revision+1 WHERE id=?1",params![id,seconds,now])?;
            tx.execute(
                "INSERT INTO sale_terms SELECT ?1,deadline_ms,remaining FROM customers WHERE id=?2",
                params![lease, id],
            )?;
            crate::shop::log(
                &tx,
                now,
                "Portal",
                &format!("Settled PHP {} · {seconds} s", cents / 100),
                Some(id),
            )?;
            json!({"reference":lease,"cents":cents,"seconds":seconds})
        }
        Action::Pause { revision } | Action::Resume { revision } => {
            let pause = matches!(cmd.action, Action::Pause { .. });
            checkpoint(&tx, now)?;
            let n = tx.execute(
                "UPDATE customers SET remaining=remaining-?2*penalty*1000,paused=?2,checkpoint=?3,revision=revision+1,pauses=pauses+?2,seen=?3
                WHERE id=?1 AND remaining>0 AND paused!=?2 AND revision=?4 AND (NOT ?2 OR (remaining>penalty*1000 AND remaining>=(SELECT low*1000 FROM temp.slot_config) AND (cap=0 OR pauses<cap) AND (SELECT manual AND (pause_limit=0 OR pause_limit>customers.pauses) FROM settings)))",
                params![id, pause, now, revision],
            )?;
            if n != 1 {
                return Err(Error::Conflict);
            }
            crate::shop::log(
                &tx,
                now,
                "Portal",
                if pause { "Paused" } else { "Resumed" },
                Some(id),
            )?;
            json!({"paused":pause})
        }
    };
    tx.execute(
        "INSERT INTO commands VALUES(?1,?2,?3,?4)",
        params![id, cmd.request, body, result.to_string()],
    )?;
    before_commit();
    tx.commit()?;
    Ok(result)
}

pub fn stats(db: &Connection, now: i64) -> Result<Value> {
    let slot = db
        .query_row(
            "SELECT id,deadline FROM leases WHERE closed IS NULL AND station=1",
            [],
            |r| Ok(json!({"id":r.get::<_,String>(0)?,"ms":r.get::<_,i64>(1)?-now})),
        )
        .optional()?;
    let (active,paused):(i64,i64)=db.query_row("SELECT count(*) FILTER(WHERE paused=0 AND NOT (SELECT held FROM link) AND remaining>?1-checkpoint),count(*) FILTER(WHERE paused=1 AND remaining>0) FROM customers",[now],|r|Ok((r.get(0)?,r.get(1)?)))?;
    let pulses: i64 = db.query_row("SELECT coalesce(sum(cents),0)/100 FROM batches", [], |r| {
        r.get(0)
    })?;
    let (sales, total): (i64, i64) = db.query_row(
        "SELECT count(*),coalesce(sum(cents),0) FROM receipts",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    Ok(
        json!({"lease":slot,"active":active,"paused":paused,"pulses":pulses,"sales":sales,"total_cents":total}),
    )
}
