use super::*;
use rand::{Rng, rngs::OsRng};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Batch {
    #[serde(default)]
    users: Option<u32>,
    #[serde(default)]
    from_issue: bool,
    #[serde(default)]
    down: u32,
    #[serde(default)]
    up: u32,
    #[serde(default)]
    alphabet: String,
    #[serde(default)]
    pesos: i64,
    minutes: i64,
    days: i64,
    count: i64,
    prefix: String,
    length: usize,
    mb: i64,
    points: i64,
    cap: i64,
    validity: i64,
    station: Option<i64>,
    #[serde(default)]
    codes: Vec<String>,
}

pub fn issue(db: &Connection, n: i64, b: Batch) -> Result<Value> {
    let prefix = b.prefix.trim().to_ascii_uppercase();
    let clean = |s: &str| s.bytes().all(|v| v.is_ascii_alphanumeric() || v == b'-');
    let users = b.users.unwrap_or(1);
    if !(1..=16).contains(&users)
        || !pricing::speeds_valid(b.down, b.up)
        || prefix.starts_with('-')
        || !(1..=10080).contains(&b.minutes)
        || !(1..=365).contains(&b.days)
        || !(1..=50).contains(&b.count)
        || prefix.len() > 8
        || !clean(&prefix)
        || !(16..=24).contains(&b.length)
        || !(0..=1000000).contains(&b.mb)
        || !(0..=100000).contains(&b.points)
        || !(0..=100).contains(&b.cap)
        || !(0..=8760).contains(&b.validity)
        || (b.from_issue && b.validity == 0)
        || (!b.codes.is_empty() && b.codes.len() != b.count as usize)
    {
        return Err(Error::Invalid);
    }
    if let Some(station) = b.station
        && !db.query_row(
            "SELECT EXISTS(SELECT 1 FROM stations WHERE id=?1 AND enabled)",
            [station],
            |r| r.get::<_, bool>(0),
        )?
    {
        return Err(Error::Invalid);
    }
    let batch = random_id()[..16].to_uppercase();
    if !(0..=100000).contains(&b.pesos) {
        return Err(Error::Invalid);
    }
    let alphabet: &[u8] = match b.alphabet.as_str() {
        "" | "readable" => b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
        "letters" => b"ABCDEFGHJKLMNPQRSTUVWXYZ",
        "hex" => b"0123456789ABCDEF",
        _ => return Err(Error::Invalid),
    };
    let mut result = vec![];
    for i in 0..b.count as usize {
        let code = if let Some(raw) = b.codes.get(i) {
            let s = raw.trim().to_ascii_uppercase();
            if !(16..=32).contains(&s.len())
                || !clean(&s)
                || !s.as_bytes()[0].is_ascii_alphanumeric()
            {
                return Err(Error::Invalid);
            }
            s
        } else {
            let tail: String = (0..b.length)
                .map(|_| alphabet[OsRng.gen_range(0..alphabet.len())] as char)
                .collect();
            format!("{prefix}{tail}")
        };
        let deadline = n + b.validity * 3600000;
        let expires = if b.from_issue {
            deadline.min(n + b.days * 86400000)
        } else {
            n + b.days * 86400000
        };
        if db.execute("INSERT INTO vouchers(digest,minutes,issued,expires,batch,mb,points,cap,validity,station) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10) ON CONFLICT(digest) DO NOTHING",params![auth::digest(&code),b.minutes,n,expires,batch,b.mb,b.points,b.cap,b.validity,b.station])?!=1{return Err(Error::Conflict)}
        let voucher = db.last_insert_rowid();
        if b.from_issue {
            db.execute(
                "INSERT INTO fixed_validity VALUES(?1,?2)",
                params![voucher, deadline],
            )?;
        }
        if users > 1 {
            db.execute(
                "INSERT INTO voucher_capacity VALUES(?1,?2)",
                params![voucher, users],
            )?;
        }
        if b.down != 0 || b.up != 0 {
            db.execute(
                "INSERT INTO voucher_speed VALUES(?1,?2,?3)",
                params![voucher, b.down, b.up],
            )?;
        }
        if b.pesos > 0 {
            db.execute(
                "INSERT INTO voucher_labels(voucher,pesos) VALUES(?1,?2)",
                params![voucher, b.pesos],
            )?;
        }
        result.push(json!({"from_issue":b.from_issue,"users":users,"down":b.down,"up":b.up,"id":voucher,"pesos":b.pesos,"code":code,"batch":batch,"minutes":b.minutes,"expires":expires,"mb":b.mb,"points":b.points,"station":b.station,"cap":b.cap,"validity":b.validity}));
    }
    shop::log(
        db,
        n,
        "Owner",
        &format!(
            "Voucher batch {batch} · {} passes · {users} per code",
            b.count
        ),
        None,
    )?;
    Ok(json!({"codes":result}))
}

pub fn grant(db: &Connection, id: &str, num: i64, now: i64) -> Result<()> {
    let (mb, points, cap, hours): (i64, i64, i64, i64) = db.query_row(
        "SELECT mb,points,cap,validity FROM vouchers WHERE id=?1",
        [num],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
    )?;
    let deadline = if let Some(end) = db
        .query_row(
            "SELECT deadline FROM fixed_validity WHERE voucher=?1",
            [num],
            |r| r.get::<_, i64>(0),
        )
        .optional()?
    {
        if now >= end {
            return Err(Error::Voucher);
        }
        end
    } else {
        pricing::topup_deadline(db, id, now, hours)?
    };
    if let Some((down, up)) = db
        .query_row(
            "SELECT down,up FROM voucher_speed WHERE id=?1",
            [num],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
    {
        pricing::cap_speed(db, id, down, up)?;
    }
    db.execute("UPDATE customers SET quota=quota+?2*1000000,deadline_ms=?3,cap=CASE WHEN cap=0 OR (?4>0 AND cap>?4) THEN ?4 ELSE cap END WHERE id=?1",params![id,mb,deadline,cap])?;
    if points > 0 {
        db.execute(
            "INSERT INTO rewards(customer,at,kind,points,minutes) VALUES(?1,?2,'Voucher',?3,0)",
            params![id, now, points],
        )?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "lowercase", deny_unknown_fields)]
pub enum Manage {
    Mcp {
        revision: i64,
        sales: bool,
        health: bool,
    },
    Distribute {
        id: i64,
        fingerprint: String,
        revision: i64,
        down: i64,
        up: i64,
    },
    Profile {
        username: String,
        revision: i64,
        permissions: Permissions,
    },
    Reprint {
        batch: String,
        entries: Vec<(i64, String)>,
    },
    Ticket {
        revision: i64,
        lines: Vec<TicketLine>,
    },
    Convert {
        client: i64,
        revision: i64,
        minutes: i64,
        code: String,
    },
    Reporter {
        permissions: Option<Permissions>,
        username: String,
        password: String,
    },
    Disable {
        username: String,
    },
    Site {
        name: String,
    },
    Approve {
        id: i64,
        fingerprint: String,
    },
    Rotate {
        id: i64,
        fingerprint: String,
    },
    Remove {
        id: i64,
    },
    Batch {
        options: Batch,
    },
    Retire {
        batch: String,
    },
    Terms {
        station: i64,
        multiplier: i64,
        share: i64,
    },
    Discover {
        station: i64,
    },
    Bind {
        station: i64,
        fingerprint: String,
    },
    Pair {
        station: i64,
        enable: bool,
    },
    Pool {
        down: i64,
        up: i64,
        version: i64,
    },
    Expense {
        request: String,
        cents: i64,
        memo: String,
    },
    Key {
        name: String,
        scope: Option<String>,
    },
    Revoke {
        id: i64,
    },
}

#[derive(serde::Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TicketLine {
    tag: String,
    color: String,
    align: String,
    text: String,
}
impl TicketLine {
    fn valid(&self) -> bool {
        let mut text = self.text.clone();
        for key in [
            "heading", "minutes", "price", "batch", "id", "points", "station",
        ] {
            text = text.replace(&format!("{{{{{key}}}}}"), "");
        }
        matches!(self.tag.as_str(), "strong" | "span" | "em")
            && matches!(self.align.as_str(), "left" | "center" | "right")
            && self.color.starts_with('#')
            && self.color.len() == 7
            && self.color[1..].bytes().all(|b| b.is_ascii_hexdigit())
            && !self.text.trim().is_empty()
            && self.text.encode_utf16().count() <= 100
            && !text
                .chars()
                .any(|c| c.is_control() || matches!(c, '<' | '>' | '{' | '}'))
    }
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Permissions {
    label: String,
    sales: bool,
    health: bool,
}
impl Permissions {
    fn validate(&self) -> Result<()> {
        if (!self.sales && !self.health)
            || self.label.trim().is_empty()
            || self.label.chars().count() > 48
            || self.label.chars().any(char::is_control)
        {
            return Err(Error::Invalid);
        }
        Ok(())
    }
}
pub fn apply(db: &mut Connection, n: i64, op: Manage) -> Result<Value> {
    if crate::setup::on_appliance() && matches!(&op,
        Manage::Terms { .. } | Manage::Discover { .. } | Manage::Bind { .. } | Manage::Pair { .. }) {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let mut result = json!({"ok":true});
    let message = match op {
        Manage::Mcp {
            revision,
            sales,
            health,
        } => {
            let token = (sales || health).then(random_id);
            if tx.execute("UPDATE mcp_access SET revision=revision+1,digest=?1,sales=?2,health=?3,seen=0 WHERE revision=?4", params![token.as_deref().map(auth::digest),sales,health,revision])?!=1{return Err(Error::Conflict)}
            result = json!({"token":token});
            format!("Changed MCP report access: sales={sales}, health={health}")
        }
        Manage::Ticket { revision, lines } => {
            if !(1..=4).contains(&lines.len()) || !lines.iter().all(TicketLine::valid) {
                return Err(Error::Invalid);
            }
            let raw = serde_json::to_string(&lines).map_err(|_| Error::Invalid)?;
            if tx.execute(
                "UPDATE ticket_design SET lines=?1,revision=revision+1 WHERE id=1 AND revision=?2",
                params![raw, revision],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            format!("Published voucher design revision {}", revision + 1)
        }
        Manage::Convert {
            client,
            revision,
            minutes,
            code,
        } => {
            if !(1..=10080).contains(&minutes)
                || code.len() != 32
                || !code.bytes().all(|b| b.is_ascii_hexdigit())
            {
                return Err(Error::Invalid);
            }
            let id = controls::device(&tx, client, revision)?;
            customers::allowed(&tx, &id)?;
            ledger::checkpoint(&tx, n)?;
            if tx.execute(
                "UPDATE customers SET remaining=remaining-?2,paused=(remaining>?2),
                 checkpoint=?3,revision=revision+1 WHERE id=?1 AND paused AND remaining>=?2
                 AND NOT EXISTS(SELECT 1 FROM pass_speed WHERE customer=customers.id) AND quota=0 AND deadline_ms=0 AND cap=0 AND penalty=0 AND pauses=0",
                params![id, minutes * 60000, n],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            result = issue(
                &tx,
                n,
                Batch {
                    users: None,
                    from_issue: false,
                    down: 0,
                    up: 0,
                    minutes,
                    days: 1,
                    count: 1,
                    prefix: String::new(),
                    length: 20,
                    mb: 0,
                    points: 0,
                    cap: 0,
                    validity: 0,
                    station: None,
                    codes: vec![code],
                    alphabet: String::new(),
                    pesos: 0,
                },
            )?;
            format!(
                "Converted {minutes} min from device #{client} to batch {}",
                result["codes"][0]["batch"]
            )
        }
        Manage::Reprint { batch, entries } => {
            if batch.len() != 16
                || !batch.bytes().all(|c| c.is_ascii_hexdigit())
                || !(1..=50).contains(&entries.len())
            {
                return Err(Error::Invalid);
            }
            let mut seen = std::collections::BTreeSet::new();
            let mut codes = Vec::new();
            let mut query=tx.prepare("SELECT v.minutes,v.expires,v.mb,v.points,v.cap,v.validity,v.station,
              coalesce(l.pesos,0),coalesce(s.down,0),coalesce(s.up,0),coalesce(c.seats,1),f.voucher IS NOT NULL
              FROM vouchers v LEFT JOIN voucher_labels l ON l.voucher=v.id LEFT JOIN voucher_speed s ON s.id=v.id
              LEFT JOIN voucher_capacity c ON c.voucher=v.id LEFT JOIN fixed_validity f ON f.voucher=v.id
              WHERE v.id=?1 AND v.batch=?2 AND v.digest=?3 AND v.used IS NULL AND v.revoked IS NULL AND v.expires>?4
              AND NOT EXISTS(SELECT 1 FROM extra_claims e WHERE e.voucher=v.id)")?;
            for (id, code) in entries {
                if id <= 0
                    || !seen.insert(id)
                    || !(16..=32).contains(&code.len())
                    || code.starts_with('-')
                    || !code
                        .bytes()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == b'-')
                {
                    return Err(Error::Invalid);
                }
                if let Some(row)=query.query_row(params![id,batch,auth::digest(&code),n], |r|Ok(json!({
                  "id":id,"code":code,"batch":batch,"minutes":r.get::<_,i64>(0)?,"expires":r.get::<_,i64>(1)?,
                  "mb":r.get::<_,i64>(2)?,"points":r.get::<_,i64>(3)?,"cap":r.get::<_,i64>(4)?,"validity":r.get::<_,i64>(5)?,
                  "station":r.get::<_,Option<i64>>(6)?,"pesos":r.get::<_,i64>(7)?,"down":r.get::<_,i64>(8)?,"up":r.get::<_,i64>(9)?,
                  "users":r.get::<_,i64>(10)?,"from_issue":r.get::<_,bool>(11)?
                }))).optional()?{codes.push(row)}
            }
            result = json!({"codes":codes});
            format!(
                "Reprint check {batch}: {} of {} unused",
                codes.len(),
                seen.len()
            )
        }
        Manage::Batch { options } => {
            result = issue(&tx, n, options)?;
            String::new()
        }
        Manage::Retire { batch } => {
            if batch.len() != 16 || !batch.bytes().all(|c| c.is_ascii_hexdigit()) {
                return Err(Error::Invalid);
            }
            let count=tx.execute("UPDATE vouchers SET revoked=?1 WHERE batch=?2 AND used IS NULL AND revoked IS NULL AND expires>?1",params![n,batch])?;
            if count == 0 {
                return Err(Error::Conflict);
            }
            format!("Retired {count} unused passes · {batch}")
        }
        Manage::Terms {
            station,
            multiplier,
            share,
        } => {
            if station <= 1 || !(25..=400).contains(&multiplier) || !(0..=100).contains(&share) {
                return Err(Error::Invalid);
            }
            if tx.execute("UPDATE stations SET multiplier=?1,share=?2 WHERE id=?3 AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?3 AND closed IS NULL) AND NOT EXISTS(SELECT 1 FROM batches WHERE station=?3 AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids))",params![multiplier,share,station])?!=1{return Err(Error::Conflict)}
            format!("Station #{station}: time {multiplier}%, commission {share}%")
        }
        Manage::Discover { station } => {
            let token = random_id();
            if tx.execute("INSERT INTO reader_invites(station,expires,digest) SELECT id,?2,?3 FROM stations WHERE id=?1 AND id>1 AND id NOT IN (SELECT station FROM retired_stations) AND reader_hash IS NULL
              ON CONFLICT(station) DO UPDATE SET expires=excluded.expires,digest=excluded.digest,board=NULL,firmware=NULL,port=NULL",params![station,n+300000,auth::digest(&token)])?!=1{return Err(Error::Conflict)}
            result = json!({"token":token});
            format!("Opened five-minute discovery for station #{station}")
        }
        Manage::Bind {
            station,
            fingerprint,
        } => {
            let digest:String=tx.query_row("DELETE FROM reader_invites WHERE station=?1 AND substr(digest,1,24)=?2 AND board IS NOT NULL AND expires BETWEEN ?3 AND ?3+300000 RETURNING digest",params![station,fingerprint,n],|r|r.get(0)).optional()?.ok_or(Error::Conflict)?;
            if tx.execute("UPDATE stations SET reader_hash=?1,heartbeat=0 WHERE id=?2 AND reader_hash IS NULL AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?2 AND closed IS NULL)",params![digest,station])?!=1{return Err(Error::Conflict)}
            format!("Approved reader for station #{station}")
        }
        Manage::Pair { station, enable } => {
            tx.execute("DELETE FROM reader_plans WHERE station=?1", [station])?;
            tx.execute("DELETE FROM reader_invites WHERE station=?1", [station])?;
            let token = random_id();
            if station<=1||tx.execute("UPDATE stations SET reader_hash=?1,heartbeat=0 WHERE id=?2 AND id NOT IN (SELECT station FROM retired_stations) AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?2 AND closed IS NULL)",params![enable.then(||auth::digest(&token)),station])?!=1{return Err(Error::Conflict)}
            tx.execute("DELETE FROM satellite_info WHERE station=?1", [station])?;
            if enable {
                result = json!({"token":token})
            }
            format!("Station #{station} reader paired: {enable}")
        }
        Manage::Pool { down, up, version } => {
            if !((down == 0 && up == 0)
                || ((16384..=100000).contains(&down) && (16384..=100000).contains(&up)))
            {
                return Err(Error::Invalid);
            }
            if tx.execute(
                "UPDATE operations SET down=?1,up=?2,version=version+1 WHERE version=?3",
                params![down, up, version],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            format!("Shared bandwidth {down}/{up} kbps")
        }
        Manage::Expense {
            request,
            cents,
            memo,
        } => {
            if request.len() != 36
                || !request.bytes().all(|v| v.is_ascii_hexdigit() || v == b'-')
                || !(1..=100000000).contains(&cents)
                || memo.trim().is_empty()
                || memo.len() > 120
                || memo.chars().any(char::is_control)
            {
                return Err(Error::Invalid);
            }
            if tx.execute("INSERT INTO expenses(request,at,cents,memo) VALUES(?1,?2,?3,?4) ON CONFLICT DO NOTHING",params![request,n,cents,memo])?!=1{return Err(Error::Conflict)}
            format!("Expense {cents} centavos · {memo}")
        }
        Manage::Distribute {
            id,
            fingerprint,
            revision,
            down,
            up,
        } => {
            if !(down == 0 && up == 0
                || (16384..=100000).contains(&down) && (16384..=100000).contains(&up))
            {
                return Err(Error::Invalid);
            }
            if tx.execute("INSERT INTO gateway_caps(site,revision,down,up)
               SELECT id,?3+1,?4,?5 FROM sites JOIN site_enrollment ON site=id
               WHERE id=?1 AND revoked IS NULL AND approved IS NOT NULL AND substr(digest,1,24)=?2
               AND coalesce((SELECT revision FROM gateway_caps WHERE site=?1),0)=?3
               ON CONFLICT(site) DO UPDATE SET revision=excluded.revision,down=excluded.down,up=excluded.up",
               params![id,fingerprint,revision,down,up])?!=1{return Err(Error::Conflict)}
            format!("Published shared bandwidth policy for gateway #{id}: {down}/{up} kbps")
        }
        Manage::Site { name } => {
            let name = name.trim();
            if name.is_empty() || name.len() > 48 || name.chars().any(char::is_control) {
                return Err(Error::Invalid);
            }
            let token = random_id();
            if tx.execute("INSERT INTO sites(name,digest) SELECT ?1,?2 WHERE (SELECT count(*) FROM sites WHERE revoked IS NULL)<100 ON CONFLICT DO NOTHING",params![name,auth::digest(&random_id())])?!=1{return Err(Error::Conflict)}
            let id = tx.last_insert_rowid();
            tx.execute(
                "INSERT INTO site_enrollment VALUES(?1,?2,?3,NULL)",
                params![id, auth::digest(&token), n],
            )?;
            result = json!({"token":token});
            format!("Pending gateway #{id} · {name}")
        }
        Manage::Approve { id, fingerprint } => {
            if fingerprint.len()!=24||tx.execute("UPDATE sites SET digest=(SELECT pending FROM site_enrollment WHERE site=?1)
                WHERE id=?1 AND revoked IS NULL AND EXISTS(SELECT 1 FROM site_enrollment WHERE site=?1 AND approved IS NULL AND substr(pending,1,24)=?2 AND issued BETWEEN ?3-900000 AND ?3)",params![id,fingerprint,n])?!=1{return Err(Error::Conflict)}
            tx.execute(
                "UPDATE site_enrollment SET pending=NULL,approved=?2 WHERE site=?1",
                params![id, n],
            )?;
            format!("Approved gateway #{id}")
        }
        Manage::Rotate { id, fingerprint } => {
            if fingerprint.len()!=24||tx.execute("UPDATE sites SET digest=?3,seen=0,version='',leases=0,wan=0,seq=0 WHERE id=?1 AND revoked IS NULL AND substr(coalesce((SELECT pending FROM site_enrollment WHERE site=?1),digest),1,24)=?2",params![id,fingerprint,auth::digest(&random_id())])?!=1{return Err(Error::Conflict)}
            let token = random_id();
            tx.execute("INSERT INTO site_enrollment VALUES(?1,?2,?3,NULL) ON CONFLICT(site) DO UPDATE SET pending=excluded.pending,issued=excluded.issued,approved=NULL",params![id,auth::digest(&token),n])?;
            result = json!({"token":token});
            tx.execute("DELETE FROM gateway_claims WHERE site=?1", [id])?;
            tx.execute("DELETE FROM gateway_caps WHERE site=?1", [id])?;
            format!("Invalidated key and requested new approval for gateway #{id}")
        }
        Manage::Remove { id } => {
            if tx.execute(
                "UPDATE sites SET revoked=?1 WHERE id=?2 AND revoked IS NULL",
                params![n, id],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            tx.execute("DELETE FROM site_enrollment WHERE site=?1", [id])?;
            tx.execute("DELETE FROM gateway_claims WHERE site=?1", [id])?;
            tx.execute("DELETE FROM gateway_caps WHERE site=?1", [id])?;
            format!("Removed gateway #{id}")
        }
        Manage::Profile {
            username,
            revision,
            permissions: p,
        } => {
            p.validate()?;
            if tx.execute("UPDATE operator_profiles SET label=?1,sales=?2,health=?3,revision=revision+1 WHERE username=?4 AND revision=?5",params![p.label.trim(),p.sales,p.health,username,revision])?!=1{return Err(Error::Conflict)}
            tx.execute("DELETE FROM logins WHERE digest IN(SELECT digest FROM report_sessions WHERE username=?1 COLLATE NOCASE)",[&username])?;
            format!(
                "Updated viewer {username}: sales={}, health={}",
                p.sales, p.health
            )
        }
        Manage::Reporter {
            username,
            password,
            permissions,
        } => {
            use argon2::{Argon2, PasswordHasher, password_hash::SaltString};
            if username.is_empty()
                || username.len() > 32
                || !username
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
                || password.trim().chars().count() < 15
                || password.len() > 256
            {
                return Err(Error::Invalid);
            }
            let hash = Argon2::default()
                .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
                .map_err(|_| Error::Internal)?
                .to_string();
            if tx.execute("INSERT INTO reporters SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM owner WHERE username=?1 COLLATE NOCASE) AND (SELECT count(*) FROM reporters)<20 ON CONFLICT DO NOTHING",params![username,hash])?!=1{return Err(Error::Conflict)}
            let p = permissions.unwrap_or_else(|| Permissions {
                label: username.clone(),
                sales: true,
                health: false,
            });
            p.validate()?;
            tx.execute(
                "INSERT INTO operator_profiles VALUES(?1,?2,?3,?4,0)",
                params![username, p.label.trim(), p.sales, p.health],
            )?;
            format!(
                "Added viewer {username}: sales={}, health={}",
                p.sales, p.health
            )
        }
        Manage::Disable { username } => {
            tx.execute("DELETE FROM logins WHERE digest IN(SELECT digest FROM report_sessions WHERE username=?1 COLLATE NOCASE)",[&username])?;
            if tx.execute("DELETE FROM reporters WHERE username=?1", [&username])? != 1 {
                return Err(Error::Conflict);
            }
            format!("Removed sales viewer {username}")
        }
        Manage::Key { name, scope } => {
            let scope = scope.as_deref().unwrap_or("summary");
            if !matches!(scope, "summary" | "sales" | "health") {
                return Err(Error::Invalid);
            }
            let name = name.trim();
            if name.is_empty() || name.len() > 36 || name.chars().any(char::is_control) {
                return Err(Error::Invalid);
            }
            let token = random_id();
            let digest = format!("{scope}:{}", auth::digest(&token));
            if tx.execute("INSERT INTO report_keys(name,digest,created) SELECT ?1,?2,?3 WHERE (SELECT count(*) FROM report_keys WHERE revoked IS NULL)<100 ON CONFLICT DO NOTHING",params![name,digest,n])?!=1{return Err(Error::Conflict)}
            result = json!({"token":token});
            format!("Issued {scope} reporting key {name}")
        }
        Manage::Revoke { id } => {
            if tx.execute(
                "UPDATE report_keys SET revoked=?1 WHERE id=?2 AND revoked IS NULL",
                params![n, id],
            )? != 1
            {
                return Err(Error::Conflict);
            }
            format!("Revoked reporting key #{id}")
        }
    };
    if !message.is_empty() {
        shop::log(&tx, n, "Owner", &message, None)?
    }
    tx.commit()?;
    Ok(result)
}
pub async fn manage(
    State(a): State<App>,
    h: HeaderMap,
    Json(op): Json<Manage>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let result = a
        .run(move |s, n| {
            auth::authorized(&s.db, &key, n)?;
            apply(&mut s.db, n, op)
        })
        .await?;
    a.updates.send_replace(());
    Ok(Json(result))
}
pub(crate) fn bearer(h: &HeaderMap) -> Result<String> {
    let token = h
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|v| v.len() == 64)
        .ok_or(Error::Unauthorized)?;
    Ok(auth::digest(token))
}
pub async fn summary(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let key = bearer(&h)?;
    a.run(move |s, n| read_summary(&s.db, &key, n, &s.network))
        .await
        .map(Json)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hardware {
    board: String,
    interface: String,
    firmware: String,
    uptime: u32,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Message {
    hardware: Option<Hardware>,
    station: i64,
    burst: Option<ledger::Burst>,
}
pub fn receive(db: &mut Connection, key: &str, n: i64, m: Message) -> Result<Value> {
    let station = m.station;
    if let Some(info) = &m.hardware
        && (m.burst.is_some()
            || [&info.board, &info.interface, &info.firmware]
                .iter()
                .any(|v| v.trim().is_empty() || v.len() > 48 || v.chars().any(char::is_control)))
    {
        return Err(Error::Invalid);
    }
    if let Some(info) = &m.hardware {
        let token = random_id();
        let digest = auth::digest(&token);
        if db.execute(
            "UPDATE reader_invites SET digest=?1,board=?2,firmware=?3,port=?4
          WHERE station=?5 AND digest=?6 AND expires BETWEEN ?7 AND ?7+300000 AND board IS NULL",
            params![
                digest,
                info.board,
                info.firmware,
                info.interface,
                station,
                key,
                n
            ],
        )? == 1
        {
            shop::log(
                db,
                n,
                "Reader",
                &format!("Station #{station} reader awaiting approval"),
                None,
            )?;
            return Ok(json!({"pending":true,"token":token,"fingerprint":&digest[..24]}));
        }
    }
    let profile = expansion::lookup(db, station)?;
    if let (Some(profile), Some(info)) = (&profile, &m.hardware)
        && (profile.board != info.board || profile.link != info.interface)
    {
        return Err(Error::Conflict);
    }
    if station <= 1
        || db.execute(
            "UPDATE stations SET heartbeat=?1 WHERE id=?2 AND reader_hash=?3 AND enabled",
            params![n, station, key],
        )? != 1
    {
        return Err(Error::Unauthorized);
    }
    if let Some(info) = m.hardware {
        db.execute("INSERT INTO satellite_info VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(station) DO UPDATE SET board=excluded.board,interface=excluded.interface,firmware=excluded.firmware,uptime=excluded.uptime,observed=excluded.observed",params![station,info.board.trim(),info.interface.trim(),info.firmware.trim(),info.uptime,n])?;
    }
    if let Some(b) = m.burst {
        return ledger::station_burst(db, b, n, "remote", station);
    }
    let lease: Option<String> = db
        .query_row(
            "SELECT id FROM leases WHERE station=?1 AND closed IS NULL",
            [station],
            |r| r.get(0),
        )
        .optional()?;
    Ok(
        json!({"profile":profile,"release":if lease.is_none(){expansion::package(db,station)?}else{None},"lease":lease,"online":!network::held(db)?,"counts":stations::pulse_map(db,station)?.counts}),
    )
}
pub async fn reader(
    State(a): State<App>,
    h: HeaderMap,
    Json(msg): Json<Message>,
) -> Result<Json<Value>> {
    let key = bearer(&h)?;
    let result = a.run(move |s, n| receive(&mut s.db, &key, n, msg)).await?;
    a.updates.send_replace(());
    Ok(Json(result))
}
pub fn settings(db: &Connection) -> Result<Value> {
    let mcp=db.query_row("SELECT revision,sales,health,seen FROM mcp_access WHERE id=1",[],|r|Ok(json!({"revision":r.get::<_,i64>(0)?,"sales":r.get::<_,bool>(1)?,"health":r.get::<_,bool>(2)?,"seen":r.get::<_,i64>(3)?})))?;
    let (revision, raw): (i64, String) = db.query_row(
        "SELECT revision,lines FROM ticket_design WHERE id=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let lines: Vec<TicketLine> = serde_json::from_str(&raw).map_err(|_| Error::Invalid)?;
    if lines.len() > 4 || !lines.iter().all(TicketLine::valid) {
        return Err(Error::Invalid);
    }
    let ticket = json!({"revision":revision,"lines":lines});
    let mut op = db.prepare(
        "SELECT username,label,sales,health,revision FROM operator_profiles ORDER BY username",
    )?;
    let operators=op.query_map([],|r|Ok(json!({"username":r.get::<_,String>(0)?,"label":r.get::<_,String>(1)?,"sales":r.get::<_,bool>(2)?,"health":r.get::<_,bool>(3)?,"revision":r.get::<_,i64>(4)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q = db.prepare("SELECT username FROM reporters ORDER BY username")?;
    let reporters = q
        .query_map([], |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q = db.prepare(
        "SELECT id,name,created,seen,CASE WHEN length(digest)=64 THEN 'summary' ELSE substr(digest,1,instr(digest,':')-1) END FROM report_keys WHERE revoked IS NULL ORDER BY id DESC",
    )?;
    let keys=q.query_map([],|r|Ok(json!({"scope":r.get::<_,String>(4)?,"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,"created":r.get::<_,i64>(2)?,"seen":r.get::<_,Option<i64>>(3)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q = db.prepare(
        "SELECT id,name,seen,version,wan,leases,seq,substr(coalesce(pending,digest),1,24),issued,approved,pending IS NOT NULL,EXISTS(SELECT 1 FROM gateway_claims WHERE site=id),
        coalesce((SELECT revision FROM gateway_caps WHERE site=id),0),
        (SELECT down FROM gateway_caps WHERE site=id),(SELECT up FROM gateway_caps WHERE site=id)
        FROM sites LEFT JOIN site_enrollment ON site=id WHERE revoked IS NULL ORDER BY name",
    )?;
    let sites=q.query_map([],|r|Ok(json!({"requested":r.get::<_,bool>(11)?,"revision":r.get::<_,i64>(12)?,"down":r.get::<_,Option<i64>>(13)?,"up":r.get::<_,Option<i64>>(14)?,"fingerprint":r.get::<_,String>(7)?,"issued":r.get::<_,Option<i64>>(8)?,"approved":r.get::<_,Option<i64>>(9)?,"pending":r.get::<_,bool>(10)?,"id":r.get::<_,i64>(0)?,"name":r.get::<_,String>(1)?,"seen":r.get::<_,i64>(2)?,"version":r.get::<_,String>(3)?,"wan":r.get::<_,bool>(4)?,"leases":r.get::<_,i64>(5)?,"seq":r.get::<_,i64>(6)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    let mut q = db.prepare("SELECT at,cents,memo FROM expenses ORDER BY id DESC LIMIT 40")?;
    let expenses=q.query_map([],|r|Ok(json!({"at":r.get::<_,i64>(0)?,"cents":r.get::<_,i64>(1)?,"memo":r.get::<_,String>(2)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(db.query_row("SELECT down,up,version FROM operations",[],|r|Ok(json!({"mcp":mcp,"ticket":ticket,"down":r.get::<_,i64>(0)?,"up":r.get::<_,i64>(1)?,"version":r.get::<_,i64>(2)?,"operators":operators,"reporters":reporters,"sites":sites,"keys":keys,"expenses":expenses})))?)
}
pub fn rates(db: &Connection, station: i64, n: i64) -> Result<Value> {
    let pct: i64 = db.query_row(
        "SELECT multiplier FROM stations WHERE id=?1",
        [station],
        |r| r.get(0),
    )?;
    let mut rates = shop::rates(db, n)?;
    rates
        .as_array_mut()
        .ok_or(Error::Internal)?
        .retain(|r| r["enabled"] == true);
    let custom = stations::overrides(db, station)?;
    for row in rates.as_array_mut().ok_or(Error::Internal)? {
        if let Some(t) = custom.iter().find(|t| row["pulses"] == t.pulses) {
            if let Some(v) = t.minutes {
                row["minutes"] = json!(v)
            }
            if let Some(v) = t.points {
                row["points"] = json!(v)
            }
            if !t.note.is_empty() {
                row["note"] = json!(t.note);
            }
        }
        let base = row["minutes"].as_i64().ok_or(Error::Internal)?;
        let bonus = row["bonus"].as_i64().ok_or(Error::Internal)?;
        let minutes = (base * pct / 100).max(1);
        row["minutes"] = json!(minutes);
        row["bonus"] = json!(((base + bonus) * pct / 100).max(1) - minutes);
    }
    let rows = rates.as_array_mut().ok_or(Error::Internal)?;
    for row in rows.iter_mut() {
        row["pulses"] = row["pesos"].clone();
    }
    rows.sort_by_key(|row| row["pulses"].as_i64());
    Ok(rates)
}

#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
pub fn qualify(db: &mut Connection, reboot: bool) {
    use ledger::{Action, Command};
    let op = |db: &mut Connection, v: Value| apply(db, 100, serde_json::from_value(v).unwrap());
    if reboot {
        crate::insights::check(db);
        crate::power::checks(db);
        let mut policy = crate::controls::policy(db).unwrap();
        assert!(!policy.show_coin && !policy.show_voucher && !policy.show_rates);
        policy.show_coin = true;
        crate::controls::save(db, 1000, policy).unwrap();
        assert_eq!(ledger::view(db, "a", 1001).unwrap()["show_coin"], true);
        assert_eq!(
            db.query_row(
                "SELECT count(*) FROM vouchers WHERE used IS NOT NULL",
                [],
                |r| r.get::<_, i64>(0)
            )
            .unwrap(),
            1
        );
        assert_eq!(
            db.query_row("SELECT sum(commission) FROM receipts", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            100
        );
        assert_eq!(
            db.query_row("SELECT heartbeat FROM stations WHERE id=2", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            0
        );
        assert_eq!(pricing::info(db, "a", 999).unwrap()["balance"], 7);
        return;
    }
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0)")
        .unwrap();
    stations::edit(
        db,
        1,
        stations::Edit::Create {
            name: "North".into(),
        },
    )
    .unwrap();
    let cmd = |db: &mut Connection, id: &str, n, action| {
        ledger::apply(
            db,
            id,
            Command {
                action,
                request: random_id(),
            },
            n,
        )
    };
    let mut batch = json!({"action":"batch","options":{"minutes":30,"count":2,"days":1,"length":18,"prefix":"NET","mb":50,"cap":1,"points":7,"validity":3,"station":2}});
    let codes = op(db, batch.clone()).unwrap();
    let code = codes["codes"][0]["code"].as_str().unwrap().to_owned();
    let redeem = || Action::Redeem { code: code.clone() };
    assert_eq!(cmd(db, "a", 102, redeem()), Err(Error::Voucher));
    for id in ["a", "b"] {
        cmd(db, id, 103, Action::Select { station: 2 }).unwrap();
    }
    cmd(db, "a", 104, redeem()).unwrap();
    assert_eq!(cmd(db, "b", 105, redeem()), Err(Error::Voucher));
    assert_eq!(ledger::view(db, "a", 105).unwrap()["quota"], 50000000);
    batch["options"]["codes"] = json!(["ABCDEFGHJKLMNPQR", code]);
    assert_eq!(op(db, batch), Err(Error::Conflict));
    assert_eq!(
        db.query_row("SELECT count(*) FROM vouchers", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        2
    );
    op(
        db,
        json!({"action":"retire","batch":codes["codes"][0]["batch"]}),
    )
    .unwrap();
    op(
        db,
        json!({"action":"terms","station":2,"multiplier":150,"share":20}),
    )
    .unwrap();
    let pair = op(db, json!({"action":"pair","station":2,"enable":true})).unwrap();
    let key = auth::digest(pair["token"].as_str().unwrap());
    assert_eq!(cmd(db, "b", 106, Action::Reserve), Err(Error::Outage));
    let ping = || Message {
        hardware: Some(Hardware {
            board: "VM".into(),
            interface: "eth0".into(),
            firmware: "1.5".into(),
            uptime: 123,
        }),
        station: 2,
        burst: None,
    };
    assert_eq!(receive(db, "bad", 107, ping()), Err(Error::Unauthorized));
    let mapping = |revision, counts| stations::Edit::Rates {
        station: 2,
        revision,
        counts: Some(counts),
        tiers: vec![],
    };
    assert!(stations::edit(db, 107, mapping(0, [1, 1, 3])).is_err());
    stations::edit(db, 107, mapping(0, [1, 2, 3])).unwrap();
    assert_eq!(
        receive(db, &key, 108, ping()).unwrap()["counts"],
        json!([1, 2, 3])
    );
    let info = &stations::inventory(db, true, 108).unwrap()[1]["hardware"];
    assert_eq!(info["uptime"], 123);
    assert_eq!(info["interface"], "eth0");
    assert!(
        stations::inventory(db, false, 108).unwrap()[1]
            .get("hardware")
            .is_none()
    );
    let lease = cmd(db, "b", 109, Action::Reserve).unwrap()["lease"]
        .as_str()
        .unwrap()
        .to_owned();
    let event = random_id();
    assert!(stations::edit(db, 109, mapping(1, [1, 5, 10])).is_err());
    let pulse = || Message {
        hardware: None,
        station: 2,
        burst: Some(ledger::Burst {
            pulses: 2,
            event: event.clone(),
            lease: lease.clone(),
        }),
    };
    assert_eq!(receive(db, &key, 110, pulse()).unwrap()["replayed"], false);
    assert_eq!(receive(db, &key, 111, pulse()).unwrap()["replayed"], true);
    assert_eq!(
        cmd(
            db,
            "b",
            112,
            Action::Finish {
                lease: lease.clone()
            }
        )
        .unwrap()["seconds"],
        5400
    );
    stations::edit(db, 113, mapping(1, [1, 5, 10])).unwrap();
    assert_eq!(receive(db, &key, 113, pulse()).unwrap()["replayed"], true);
    let entry = json!({"action":"expense","request":"00000000-1111-2222-3333-444444444444","memo":"Paper","cents":50});
    op(db, entry.clone()).unwrap();
    assert_eq!(op(db, entry), Err(Error::Conflict));
    let report = shop::report(db, 113).unwrap();
    assert_eq!(report["daily"][0]["expense"], 50);
    assert_eq!(report["daily"][0]["commission"], 100);
    assert_eq!(report["daily"][0]["cents"], 500);
    op(
        db,
        json!({"action":"pool","down":20000,"up":18000,"version":0}),
    )
    .unwrap();
    op(db, json!({"action":"key","name":"report"})).unwrap();
    op(db, json!({"action":"revoke","id":1})).unwrap();
    assert_eq!(settings(db).unwrap()["keys"], json!([]));
    let mut policy = crate::controls::policy(db).unwrap();
    assert!(policy.show_coin && policy.show_voucher && policy.show_rates);
    policy.show_coin = false;
    policy.show_voucher = false;
    policy.show_rates = false;
    crate::controls::save(db, 115, policy).unwrap();
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn operations_cycle() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        qualify(&mut db, false);
        ledger::initialize(&mut db, 900).unwrap();
        qualify(&mut db, true);
    }
    #[test]
    fn printed_price_is_not_a_sale() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        for alphabet in ["letters", "hex", "readable"] {
            let batch=serde_json::from_value(json!({"action":"batch","options":{"minutes":60,"days":1,"count":3,"length":20,"prefix":"TEST-","mb":0,"points":0,"cap":0,"validity":0,"station":null,"alphabet":alphabet,"pesos":15}})).unwrap();
            let result = apply(&mut db, 10, batch).unwrap();
            for row in result["codes"].as_array().unwrap() {
                let code = &row["code"].as_str().unwrap()[5..];
                assert_eq!(code.len(), 20);
                assert!(code.bytes().all(|b| match alphabet {
                    "letters" => b.is_ascii_uppercase(),
                    "hex" => b.is_ascii_hexdigit(),
                    _ => b.is_ascii_alphanumeric(),
                }));
                assert_eq!(row["pesos"], 15);
            }
        }
        ledger::initialize(&mut db, 11).unwrap();
        assert_eq!(shop::report(&db, 11).unwrap()["vouchers"][0]["pesos"], 15);
        assert_eq!(
            db.query_row("SELECT count(*) FROM receipts", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
    #[test]
    fn conversion_conserves_time_and_rolls_back_duplicate_codes() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("conversion.sqlite");
        let mut db = Connection::open(&path).unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint,paused,remaining) VALUES('a',0,1,120123),('b',0,0,0)").unwrap();
        let code = "AF".repeat(16);
        let transfer = |revision, minutes| Manage::Convert {
            client: 1,
            revision,
            minutes,
            code: code.clone(),
        };
        assert!(apply(&mut db, 1, transfer(0, 3)).is_err());
        apply(&mut db, 2, transfer(0, 1)).unwrap();
        drop(db);
        let mut db = Connection::open(&path).unwrap();
        ledger::initialize(&mut db, 3).unwrap();
        assert!(apply(&mut db, 3, transfer(0, 1)).is_err());
        assert!(apply(&mut db, 4, transfer(1, 1)).is_err());
        let redeem = || ledger::Command {
            action: ledger::Action::Redeem { code: code.clone() },
            request: random_id(),
        };
        ledger::apply(&mut db, "b", redeem(), 5).unwrap();
        drop(db);
        let mut db = Connection::open(&path).unwrap();
        ledger::initialize(&mut db, 5).unwrap();
        assert!(ledger::apply(&mut db, "a", redeem(), 5).is_err());
        assert_eq!(
            db.query_row("SELECT sum(remaining) FROM customers", [], |r| r
                .get::<_, i64>(0))
                .unwrap(),
            120123
        );
        db.execute_batch("UPDATE customers SET quota=1 WHERE id='a'")
            .unwrap();
        assert!(
            apply(
                &mut db,
                6,
                Manage::Convert {
                    client: 1,
                    revision: 1,
                    minutes: 1,
                    code: "BC".repeat(16)
                }
            )
            .is_err()
        );
    }
    #[test]
    fn voucher_retirement_and_expiry_preserve_spent_credit() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0),('c',0)")
            .unwrap();
        let issue = |db: &mut Connection, codes: &[&str]| {
            let op = json!({"action":"batch","options":{
                "minutes":30,"count":codes.len(),"days":1,"length":18,"prefix":"",
                "mb":0,"cap":0,"points":7,"validity":0,"codes":codes
            }});
            apply(db, 10, serde_json::from_value(op).unwrap()).unwrap()
        };
        let batch = issue(&mut db, &["ABCDEF1234567890", "ABCDEF1234567891"]);
        let expiring = issue(&mut db, &["ABCDEF1234567892"]);
        let redeem = |db: &mut Connection, id, n, row: &Value| {
            let action = ledger::Action::Redeem {
                code: row["code"].as_str().unwrap().to_owned(),
            };
            ledger::apply(
                db,
                id,
                ledger::Command {
                    action,
                    request: random_id(),
                },
                n,
            )
        };
        redeem(&mut db, "a", 12, &batch["codes"][0]).unwrap();
        let op = json!({"action":"retire","batch":batch["codes"][0]["batch"]});
        apply(&mut db, 13, serde_json::from_value(op).unwrap()).unwrap();
        assert_eq!(
            redeem(&mut db, "b", 14, &batch["codes"][1]),
            Err(Error::Voucher)
        );
        let deadline = 10 + 86_400_000;
        assert_eq!(
            redeem(&mut db, "c", deadline, &expiring["codes"][0]),
            Err(Error::Voucher)
        );
        for (id, balance) in [("a", 7), ("b", 0), ("c", 0)] {
            assert_eq!(
                pricing::info(&db, id, deadline).unwrap()["balance"],
                balance
            );
        }
        let intact: i64 = db
            .query_row(
                "SELECT count(*) FROM vouchers WHERE customer='a' AND used=12 AND revoked IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(intact, 1);
    }
    #[test]
    fn two_customer_race() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 0).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0),('b',0)")
            .unwrap();
        let result=apply(&mut db,10,serde_json::from_value(json!({"action":"batch","options":{"minutes":60,"count":1,"days":2,"length":20,"prefix":"","mb":0,"cap":0,"points":1,"validity":0}})).unwrap()).unwrap();
        let gate = std::sync::Barrier::new(2);
        let db = std::sync::Mutex::new(db);
        std::thread::scope(|s| {
            let redeem = |id| {
                gate.wait();
                ledger::apply(
                    &mut db.lock().unwrap(),
                    id,
                    ledger::Command {
                        request: random_id(),
                        action: ledger::Action::Redeem {
                            code: result["codes"][0]["code"].as_str().unwrap().to_owned(),
                        },
                    },
                    11,
                )
            };
            let a = s.spawn(move || redeem("a"));
            let b = s.spawn(move || redeem("b"));
            assert_ne!(a.join().unwrap().is_ok(), b.join().unwrap().is_ok());
        });
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Beacon {
    seq: i64,
    version: String,
    wan: bool,
    leases: i64,
}
fn beacon(db: &Connection, key: &str, n: i64, b: Beacon) -> Result<Value> {
    if b.seq < 1
        || !(0..=128).contains(&b.leases)
        || b.version.is_empty()
        || b.version.len() > 40
        || !b
            .version
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".-+".contains(&c))
    {
        return Err(Error::Invalid);
    }
    if db.execute("UPDATE sites SET seq=?1,version=?2,wan=?3,leases=?4,seen=?5 WHERE digest=?6 AND revoked IS NULL AND seq<?1",params![b.seq,b.version,b.wan,b.leases,n,key])?!=1{return Err(Error::Unauthorized)}
    let mut response = json!({"ack":b.seq});
    if let Some(policy)=db.query_row("SELECT revision,down,up FROM gateway_caps JOIN sites ON site=id WHERE digest=?1 AND revoked IS NULL",[key],|r|Ok(json!({"revision":r.get::<_,i64>(0)?,"down":r.get::<_,i64>(1)?,"up":r.get::<_,i64>(2)?}))).optional()?{
        response["shared_pool"]=policy;
    }
    Ok(response)
}
fn claim(db: &mut Connection, key: &str, n: i64) -> Result<Value> {
    let tx = db.transaction()?;
    let token = random_id();
    let digest = auth::digest(&token);
    let site: i64 = tx
        .query_row(
            "UPDATE site_enrollment SET pending=?1 WHERE pending=?2 AND approved IS NULL
      AND issued BETWEEN ?3-900000 AND ?3 AND site IN (SELECT id FROM sites WHERE revoked IS NULL)
      AND site NOT IN (SELECT site FROM gateway_claims) RETURNING site",
            params![digest, key, n],
            |r| r.get(0),
        )
        .optional()?
        .ok_or(Error::Unauthorized)?;
    tx.execute("INSERT INTO gateway_claims VALUES(?1,?2)", params![site, n])?;
    shop::log(
        &tx,
        n,
        "Fleet",
        &format!("Gateway #{site} requested approval"),
        None,
    )?;
    tx.commit()?;
    Ok(json!({"site":site,"token":token,"fingerprint":&digest[..24]}))
}
pub async fn join(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let key = bearer(&h)?;
    let result = a.run(move |s, n| claim(&mut s.db, &key, n)).await?;
    a.updates.send_replace(());
    Ok(Json(result))
}

#[test]
fn join_and_scoped_pool() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 1).unwrap();
    let invite = |db: &mut Connection, name: &str| {
        auth::digest(
            apply(db, 2, Manage::Site { name: name.into() }).unwrap()["token"]
                .as_str()
                .unwrap(),
        )
    };
    let a = invite(&mut db, "West");
    let b = invite(&mut db, "East");
    let response = claim(&mut db, &a, 3).unwrap();
    let k = auth::digest(response["token"].as_str().unwrap());
    assert_eq!(response["fingerprint"], k[..24]);
    assert!(claim(&mut db, &a, 4).is_err() && claim(&mut db, &k, 4).is_err());
    assert!(claim(&mut db, &b, 900003).is_err());
    let ping = |seq| Beacon {
        seq,
        version: "dev".into(),
        wan: true,
        leases: 2,
    };
    let publish = || Manage::Distribute {
        id: 1,
        fingerprint: k[..24].into(),
        revision: 0,
        down: 23000,
        up: 18000,
    };
    assert!(apply(&mut db, 5, publish()).is_err());
    assert!(beacon(&db, &k, 5, ping(1)).is_err());
    for (id, key) in [(1, &k), (2, &b)] {
        apply(
            &mut db,
            6,
            Manage::Approve {
                id,
                fingerprint: key[..24].into(),
            },
        )
        .unwrap();
    }
    apply(&mut db, 7, publish()).unwrap();
    assert!(apply(&mut db, 8, publish()).is_err());
    ledger::initialize(&mut db, 9).unwrap();
    assert_eq!(
        beacon(&db, &k, 10, ping(1)).unwrap()["shared_pool"],
        json!({"revision":1,"down":23000,"up":18000})
    );
    assert_eq!(beacon(&db, &b, 10, ping(1)).unwrap(), json!({"ack":1}));
    apply(&mut db, 11, Manage::Remove { id: 1 }).unwrap();
    assert!(beacon(&db, &k, 12, ping(2)).is_err());
}
pub async fn sync(
    State(a): State<App>,
    h: HeaderMap,
    Json(b): Json<Beacon>,
) -> Result<Json<Value>> {
    let key = bearer(&h)?;
    let result = a.run(move |s, n| beacon(&s.db, &key, n, b)).await?;
    a.updates.send_replace(());
    Ok(Json(result))
}
pub async fn mcp(State(a): State<App>, h: HeaderMap, Json(msg): Json<Value>) -> Result<Response> {
    let key = bearer(&h)?;
    a.run(move |s,n|{
        let (sales,health):(bool,bool)=s.db.query_row("UPDATE mcp_access SET seen=?1 WHERE digest=?2 RETURNING sales,health",params![n,key],|r|Ok((r.get(0)?,r.get(1)?))).optional()?.ok_or(Error::Unauthorized)?;
        let id=&msg["id"];
        let method=msg["method"].as_str().unwrap_or("");
        if msg["jsonrpc"]!="2.0"{return Err(Error::Invalid)}
        if method=="notifications/initialized"&&msg.get("id").is_none(){return Ok(StatusCode::ACCEPTED.into_response())}
        if !id.is_string()&&!id.is_i64(){return Err(Error::Invalid)}
        let mut tools=Vec::new();
        for (name,allowed) in [("vx_daily",sales),("vx_health",health)]{
            if allowed{tools.push(json!({"name":name,"description":"Read-only WiFi aggregate","inputSchema":{"type":"object","properties":{},"additionalProperties":false}}))}
        }
        let fail=|code:i64,reason:&str|Json(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":reason}})).into_response();
        let result=match method{
            "initialize"=>json!({"protocolVersion":"2025-03-26","capabilities":{"tools":{}},"serverInfo":{"name":"VerizonX","version":env!("CARGO_PKG_VERSION")}}),
            "ping"=>json!({}),
            "tools/list"=>json!({"tools":tools}),
            "tools/call"=>{
                let params=&msg["params"];
                if params.get("arguments").is_some_and(|args|args!=&json!({})){return Ok(fail(-32602,"No arguments accepted"))}
                let report=match params["name"].as_str(){
                    Some("vx_daily") if sales=>shop::report(&s.db,n)?["daily"].take(),
                    Some("vx_health") if health=>json!({"wan":s.network.wan,"leases":s.network.leases.len(),"version":env!("CARGO_PKG_VERSION")}),
                    _=>return Ok(fail(-32602,"Unavailable tool"))
                };
                json!({"content":[{"type":"text","text":report.to_string()}]})
            }
            _=>return Ok(fail(-32601,"Unknown method"))
        };
        Ok(Json(json!({"jsonrpc":"2.0","id":id,"result":result})).into_response())
    }).await
}
fn read_summary(db: &Connection, key: &str, n: i64, net: &network::Network) -> Result<Value> {
    let scope:String=db.query_row("UPDATE report_keys SET seen=?1 WHERE digest IN (?2,'sales:'||?2,'health:'||?2,'summary:'||?2) AND revoked IS NULL RETURNING CASE WHEN length(digest)=64 THEN 'summary' ELSE substr(digest,1,instr(digest,':')-1) END",params![n,key],|r|r.get(0)).optional()?.ok_or(Error::Unauthorized)?;
    let mut v = json!({"time":n});
    if matches!(scope.as_str(), "sales" | "summary") {
        v["daily"] = shop::report(db, n)?["daily"].take();
    }
    if matches!(scope.as_str(), "health" | "summary") {
        v["version"] = json!(env!("CARGO_PKG_VERSION"));
        v["wan"] = json!(net.wan);
        v["leases"] = json!(net.leases.len());
    }
    Ok(v)
}
#[cfg(test)]
#[test]
fn fleet_scopes() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 1).unwrap();
    let mk = |db: &mut Connection, op| {
        auth::digest(apply(db, 3, op).unwrap()["token"].as_str().unwrap())
    };
    let a = mk(&mut db, Manage::Site { name: "A".into() });
    let b = mk(&mut db, Manage::Site { name: "B".into() });
    let report = mk(
        &mut db,
        Manage::Key {
            name: "Read".into(),
            scope: None,
        },
    );
    let ping = || Beacon {
        seq: 1,
        version: "dev.21".into(),
        wan: true,
        leases: 12,
    };
    assert_eq!(beacon(&db, &a, 4, ping()), Err(Error::Unauthorized));
    let pending = settings(&db).unwrap();
    assert_eq!(pending["sites"][0]["pending"], true);
    assert!(!pending.to_string().contains(&a));
    let approve = |id, key: &str| Manage::Approve {
        id,
        fingerprint: key[..24].into(),
    };
    assert!(apply(&mut db, 5, approve(1, &b)).is_err());
    assert!(apply(&mut db, 900004, approve(1, &a)).is_err());
    apply(&mut db, 6, approve(1, &a)).unwrap();
    assert!(apply(&mut db, 7, approve(1, &a)).is_err());
    apply(&mut db, 8, approve(2, &b)).unwrap();
    ledger::initialize(&mut db, 9).unwrap();
    beacon(&db, &a, 10, ping()).unwrap();
    assert_eq!(beacon(&db, &a, 11, ping()), Err(Error::Unauthorized));
    beacon(&db, &b, 11, ping()).unwrap();
    assert_eq!(beacon(&db, &report, 11, ping()), Err(Error::Unauthorized));
    let net = network::Network::default();
    assert_eq!(read_summary(&db, &a, 11, &net), Err(Error::Unauthorized));
    db.execute("UPDATE report_keys SET digest=?1 WHERE id=1", [&report])
        .unwrap();
    let v = read_summary(&db, &report, 12, &net).unwrap();
    assert!(v["daily"].is_array() && v.get("audit").is_none() && v.get("business").is_none());
    for scope in ["sales", "health"] {
        let digest = mk(
            &mut db,
            Manage::Key {
                name: scope.into(),
                scope: Some(scope.into()),
            },
        );
        let reply = read_summary(&db, &digest, 12, &net).unwrap();
        assert_eq!(reply.get("daily").is_some(), scope == "sales");
        assert_eq!(reply.get("wan").is_some(), scope == "health");
        let key = &settings(&db).unwrap()["keys"][0];
        assert_eq!(key["scope"], scope);
        assert_eq!(key["seen"], 12);
        assert_eq!(key["created"], 3);
        assert!(!key.to_string().contains(&digest));
    }
    apply(&mut db, 13, Manage::Revoke { id: 1 }).unwrap();
    assert_eq!(
        read_summary(&db, &report, 14, &net),
        Err(Error::Unauthorized)
    );
    let rotated = apply(
        &mut db,
        13,
        Manage::Rotate {
            id: 2,
            fingerprint: b[..24].into(),
        },
    )
    .unwrap();
    let new_key = auth::digest(rotated["token"].as_str().unwrap());
    assert_eq!(
        beacon(&db, &b, 14, Beacon { seq: 2, ..ping() }),
        Err(Error::Unauthorized)
    );
    assert_eq!(beacon(&db, &new_key, 14, ping()), Err(Error::Unauthorized));
    apply(&mut db, 15, approve(2, &new_key)).unwrap();
    beacon(&db, &new_key, 16, ping()).unwrap();
    apply(&mut db, 13, Manage::Remove { id: 1 }).unwrap();
    assert_eq!(
        beacon(&db, &a, 15, Beacon { seq: 2, ..ping() }),
        Err(Error::Unauthorized)
    );
}

pub fn viewer(db: &Connection, digest: &str, n: i64) -> Result<bool> {
    Ok(db.query_row("SELECT EXISTS(SELECT 1 FROM report_sessions JOIN logins USING(digest) JOIN reporters USING(username) WHERE digest=?1 AND expires>?2)",params![digest,n],|r|r.get(0))?)
}
fn viewer_scope(db: &Connection, key: &str, n: i64) -> Result<(String, bool, bool)> {
    db.query_row("SELECT p.label,p.sales,p.health FROM report_sessions r JOIN logins l USING(digest) JOIN operator_profiles p ON p.username=r.username WHERE r.digest=?1 AND l.expires>?2",params![key,n],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?.ok_or(Error::Unauthorized)
}
pub async fn reports(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move|s,n|{
    let (label,sales,health)=viewer_scope(&s.db,&key,n)?;
    let mut out=json!({"label":label});
    if sales{out["daily"]=shop::report(&s.db,n)?["daily"].take();}
    if health{
        let stats=ledger::stats(&s.db,n)?;
        out["health"]=json!({"wan":s.network.wan,"dns":s.network.dns,"active":stats["active"],"paused":stats["paused"],"held":network::held(&s.db)?});
    }
    Ok(Json(out))
 }).await
}
pub async fn sales(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| {
        if !viewer_scope(&s.db, &key, n)?.1 {
            return Err(Error::Unauthorized);
        }
        Ok(Json(shop::report(&s.db, n)?["daily"].take()))
    })
    .await
}
#[cfg(test)]
#[test]
fn sales_viewer_has_no_owner_rights() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute("INSERT INTO owner VALUES(1,'admin','placeholder')", [])
        .unwrap();
    let username = String::from("staff");
    let password = random_id();
    apply(
        &mut db,
        1,
        Manage::Reporter {
            permissions: None,
            username: username.clone(),
            password: password.clone(),
        },
    )
    .unwrap();
    let token = auth::login(
        &mut db,
        std::path::Path::new("unused"),
        auth::Credentials {
            username: username.clone(),
            password,
            challenge: None,
            device: String::new(),
            setup_code: None,
        },
        2,
    )
    .unwrap();
    let key = auth::digest(&token);
    assert!(viewer(&db, &key, 3).unwrap());
    assert_eq!(auth::authorized(&db, &key, 3), Err(Error::Unauthorized));
    apply(&mut db, 4, Manage::Disable { username }).unwrap();
    assert!(!viewer(&db, &key, 5).unwrap());
    assert_eq!(auth::authorized(&db, &key, 5), Err(Error::Unauthorized));
}

#[test]
fn reprint_only_matches_unused_originals() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let batch=serde_json::from_value(json!({"action":"batch","options":{"minutes":15,"days":1,"count":3,"length":16,"prefix":"","mb":10,"validity":3,"cap":2,"points":1,"users":2,"from_issue":true,"down":750,"up":300}})).unwrap();
    let issued = apply(&mut db, 10, batch).unwrap();
    let rows = issued["codes"].as_array().unwrap();
    let entries: Vec<_> = rows
        .iter()
        .map(|v| {
            (
                v["id"].as_i64().unwrap(),
                v["code"].as_str().unwrap().to_owned(),
            )
        })
        .collect();
    let check = |entries| Manage::Reprint {
        batch: rows[0]["batch"].as_str().unwrap().into(),
        entries,
    };
    ledger::initialize(&mut db, 20).unwrap();
    assert_eq!(apply(&mut db, 25, check(entries.clone())).unwrap(), issued);
    assert_eq!(
        apply(&mut db, 26, check(vec![entries[0].clone(); 2])),
        Err(Error::Invalid)
    );
    assert_eq!(
        apply(
            &mut db,
            27,
            check(vec![(entries[0].0, entries[1].1.clone())])
        )
        .unwrap()["codes"],
        json!([])
    );
    db.execute("UPDATE vouchers SET revoked=30 WHERE id=?1", [entries[0].0])
        .unwrap();
    db.execute("UPDATE vouchers SET expires=31 WHERE id=?1", [entries[1].0])
        .unwrap();
    assert_eq!(
        apply(&mut db, 32, check(entries.clone())).unwrap()["codes"],
        json!([rows[2]])
    );
    let logs: String = db
        .query_row("SELECT group_concat(detail) FROM audit", [], |r| r.get(0))
        .unwrap();
    assert!(!entries.iter().any(|(_, code)| logs.contains(code)));
}
