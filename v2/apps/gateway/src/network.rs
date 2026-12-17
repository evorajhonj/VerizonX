use super::*;
use rusqlite::params;
use serde::Deserialize;

pub fn prefix() -> &'static str {
    static PREFIX: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    PREFIX.get_or_init(|| std::env::var("VX_PREFIX").unwrap_or_else(|_| "192.0.2".into()))
}
#[derive(Default)]
pub struct Network {
    pub lab: bool,
    #[cfg(feature = "net-lab")]
    pub identities: std::collections::BTreeMap<u8, String>,
    pub bindings: std::collections::BTreeMap<u8, String>,
    pub names: std::collections::BTreeMap<u8, String>,
    pub leases: Vec<u8>,
    pub applied: bool,
    pub dns: bool,
    pub wan: bool,
}

pub fn held(db: &Connection) -> Result<bool> {
    Ok(db.query_row("SELECT held FROM link", [], |r| r.get(0))?)
}

pub fn set_hold(db: &mut Connection, hold: bool, now: i64) -> Result<bool> {
    if held(db)? == hold {
        return Ok(false);
    }
    let tx = db.transaction()?;
    if hold {
        ledger::checkpoint(&tx, now)?;
        tx.execute(
            "UPDATE leases SET closed=?1,outcome='saved' WHERE closed IS NULL",
            [now],
        )?;
    } else {
        tx.execute(
            "UPDATE customers SET checkpoint=?1 WHERE remaining>0",
            [now],
        )?;
    }
    shop::log(
        &tx,
        now,
        "Gateway",
        if hold {
            "Service hold"
        } else {
            "Service restored"
        },
        None,
    )?;
    tx.execute("UPDATE link SET held=?1", [hold])?;
    tx.commit()?;
    Ok(true)
}

#[derive(Deserialize)]
pub struct Limits {
    pub client: i64,
    pub down: u32,
    pub up: u32,
    pub exempt: Option<bool>,
    pub version: i64,
}
fn configure(db: &Connection, limits: Limits) -> Result<()> {
    if ![limits.down, limits.up]
        .iter()
        .all(|k| (128..=100000).contains(k))
    {
        return Err(Error::Invalid);
    }
    let changed = db.execute(
        "UPDATE bandwidth SET down=?1,up=?2,version=version+1 WHERE client=?3 AND version=?4",
        params![limits.down, limits.up, limits.client, limits.version],
    )?;
    if changed != 1 {
        return Err(Error::Conflict);
    }
    if let Some(skip) = limits.exempt {
        db.execute(if skip{"INSERT OR IGNORE INTO pool_exempt SELECT customer FROM bandwidth WHERE client=?1"}else{"DELETE FROM pool_exempt WHERE customer=(SELECT customer FROM bandwidth WHERE client=?1)"},[limits.client])?;
    }
    Ok(())
}
pub async fn limits(
    State(app): State<App>,
    h: HeaderMap,
    Json(limits): Json<Limits>,
) -> Result<Json<Value>> {
    let actor = auth::identity(&h, ADMIN_COOKIE)?;
    app.run(move |s, n| {
        auth::authorized(&s.db, &actor, n)?;
        let tx = s.db.transaction()?;
        let detail = format!(
            "Client #{}: {}/{} kbit/s; pool: {}",
            limits.client,
            limits.down,
            limits.up,
            match limits.exempt {
                Some(true) => "exempt",
                Some(false) => "shared",
                None => "unchanged",
            }
        );
        configure(&tx, limits)?;
        shop::log(&tx, n, "Owner", &detail, None)?;
        tx.commit()?;
        s.network.applied = false;
        Ok(())
    })
    .await?;
    app.updates.send_replace(());
    Ok(Json(json!({"saved":true})))
}

#[derive(Deserialize)]
pub struct Sim {
    offline: bool,
}
pub async fn simulate(
    State(app): State<App>,
    h: HeaderMap,
    Json(sim): Json<Sim>,
) -> Result<Json<Value>> {
    let actor = auth::identity(&h, ADMIN_COOKIE)?;
    app.run(move |s, n| {
        auth::authorized(&s.db, &actor, n)?;
        if s.network.lab {
            return Err(Error::Conflict);
        }
        set_hold(&mut s.db, sim.offline, n)?;
        Ok(())
    })
    .await?;
    app.updates.send_replace(());
    Ok(Json(json!({"offline":sim.offline})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Directory {
    search: String,
    group: String,
    presence: String,
    page: u32,
}
pub async fn directory(
    State(a): State<App>,
    h: HeaderMap,
    Json(filter): Json<Directory>,
) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        roster(&s.db, &s.network, n, Some(filter))
    })
    .await
    .map(Json)
}
fn lease_neighbors(net: &Network, arp: &str) -> Vec<Value> {
    let mut entries = std::collections::BTreeMap::new();
    for line in arp.lines().take(1024) {
        let mut cols = line.split_ascii_whitespace();
        let (Some(addr), _, Some("0x2"), Some(mac), _, Some("vxlan0")) = (
            cols.next(),
            cols.next(),
            cols.next(),
            cols.next(),
            cols.next(),
            cols.next(),
        ) else {
            continue;
        };
        if setup::valid(mac) {
            entries.insert(addr, mac);
        }
    }
    net.leases.iter().take(128).map(|ip|{
        let addr=format!("{}.{ip}",prefix());
        let mac=entries.get(addr.as_str());
        json!({"ip":addr,"name":net.names.get(ip),"mac":mac,"bound":net.bindings.contains_key(ip)})
    }).collect()
}

#[test]
fn only_current_hotspot_leases_get_neighbor_details() {
    let net = Network {
        leases: vec![20, 21, 22, 23],
        ..Network::default()
    };
    let arp = format!(
        "{0}.20 0x1 0x2 02:00:00:00:00:20 * vxlan0
{0}.21 0x1 0x2 02:00:00:00:00:21 * vxwan0
{0}.22 0x1 0x0 02:00:00:00:00:22 * vxlan0
{0}.23 0x1 0x2 invalid * vxlan0
{0}.24 0x1 0x2 02:00:00:00:00:24 * vxlan0",
        prefix()
    );
    let rows = lease_neighbors(&net, &arp);
    assert_eq!(rows.len(), 4);
    assert_eq!(rows[0]["mac"], "02:00:00:00:00:20");
    assert!(rows[1..].iter().all(|v| v["mac"].is_null()));
}
pub fn report(db: &Connection, net: &Network, now: i64) -> Result<Value> {
    let mut report = roster(db, net, now, None)?;
    if net.lab {
        let cache = std::fs::read_to_string("/proc/net/arp").ok();
        report["neighbors"] = json!(lease_neighbors(net, cache.as_deref().unwrap_or_default()));
        report["neighbor_cache"] = json!(cache.is_some());
    }
    Ok(report)
}
fn roster(db: &Connection, net: &Network, now: i64, filter: Option<Directory>) -> Result<Value> {
    let hold = held(db)?;
    let mut events=db.prepare("SELECT at,detail FROM audit WHERE actor='Gateway' AND detail IN ('Service hold','Service restored') ORDER BY id DESC LIMIT 12")?;
    let transitions = events
        .query_map([], |r| {
            Ok(json!({"at":r.get::<_,i64>(0)?,"state":r.get::<_,String>(1)?}))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let columns="SELECT b.client,c.id,b.down,b.up,b.version,c.paused,
      max(0,c.remaining-CASE WHEN c.paused OR ?1 THEN 0 ELSE max(0,?2-c.checkpoint) END) AS balance,c.alias,c.revision,c.seen,c.created_at,c.pauses,d.mac,d.ip,d.changed,x.reason,ap.customer IS NOT NULL,c.deadline_ms,c.cap,coalesce(m.kind,'guest'),coalesce((SELECT sum(points) FROM rewards r JOIN reward_station m ON m.reward=r.id WHERE r.customer=c.id AND m.station=c.station),0),coalesce((SELECT mode FROM topup_terms WHERE customer=c.id),'strict'),EXISTS(SELECT 1 FROM pool_exempt WHERE customer=c.id),min(b.down,coalesce(nullif(ps.down,0),b.down)),min(b.up,coalesce(nullif(ps.up,0),b.up)),coalesce(ps.down,0),coalesce(ps.up,0),
      (SELECT coalesce(sum(cents),0) FROM batches WHERE customer=c.id AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids)),
      (SELECT json_group_array(json_object('event',event,'cents',cents,'station',station,'at',created)) FROM
       (SELECT event,cents,station,created FROM batches WHERE customer=c.id AND spent_on IS NULL AND event NOT IN (SELECT event FROM deposit_voids) ORDER BY created DESC,event LIMIT 20)),c.station
      FROM customers c JOIN bandwidth b ON c.id=b.customer LEFT JOIN pass_speed ps ON ps.customer=c.id LEFT JOIN device_links d ON d.customer=c.id LEFT JOIN restrictions x ON x.customer=c.id LEFT JOIN infrastructure ap ON ap.customer=c.id LEFT JOIN wifi_members m ON m.customer=c.id
";
    let mut args = vec![rusqlite::types::Value::Integer(i64::from(hold)), now.into()];
    let is_directory = filter.is_some();
    let condition = if let Some(filter) = filter {
        if filter.page > 100000
            || filter.search.len() > 256
            || !matches!(
                filter.group.as_str(),
                "all" | "ap" | "guest" | "member" | "subscriber"
            )
            || !matches!(
                filter.presence.as_str(),
                "any" | "paused" | "online" | "offline"
            )
        {
            return Err(Error::Invalid);
        }
        let live=net.bindings.iter().filter(|(ip,_)|net.leases.contains(ip)).map(|(ip,id)|json!({"id":id,"ip":format!("{}.{ip}",prefix()),"name":net.names.get(ip)})).collect::<Vec<_>>();
        args.extend([
            json!(live).to_string().into(),
            filter.group.into(),
            filter.presence.into(),
            filter.search.trim().to_owned().into(),
            (i64::from(filter.page) * 50).into(),
        ]);
        " LEFT JOIN json_each(?3) live ON json_extract(live.value,'$.id')=c.id
       WHERE NOT EXISTS(SELECT 1 FROM cleared_devices z WHERE z.customer=c.id)
       AND (?4='all' OR CASE WHEN ap.customer IS NOT NULL THEN 'ap' ELSE coalesce(m.kind,'guest') END=?4)
       AND (?5='any' OR (?5='paused' AND c.paused AND balance>0) OR (?5='online' AND live.value IS NOT NULL) OR (?5='offline' AND live.value IS NULL))
       AND (?6='' OR instr(lower(b.client||' '||c.alias||' '||coalesce(d.mac,'')||' '||coalesce(d.ip,'')||' '||coalesce(json_extract(live.value,'$.ip'),'')||' '||coalesce(json_extract(live.value,'$.name'),'')),lower(?6))>0)
       ORDER BY b.client DESC LIMIT 51 OFFSET ?7"
    } else {
        "      WHERE m.customer IS NOT NULL OR x.customer IS NOT NULL OR ap.customer IS NOT NULL OR c.id IN (
         SELECT cc.id FROM customers cc JOIN bandwidth bb ON cc.id=bb.customer WHERE NOT EXISTS(SELECT 1 FROM cleared_devices z WHERE z.customer=cc.id)
         ORDER BY (cc.remaining>0) DESC,cc.seen DESC,bb.client DESC LIMIT 128)
      ORDER BY (balance>0) DESC,c.seen DESC,b.client DESC"
    };
    let mut query = db.prepare(&format!("{columns}{condition}"))?;
    let mut rows=query.query_map(rusqlite::params_from_iter(args),|r|{
        let id:String=r.get(1)?;
        let bound=net.bindings.iter().find(|(_,customer)|**customer==id).map(|(ip,_)|ip);
        let hostname=bound.and_then(|ip|net.names.get(ip));
        let ip=bound.map(|ip|format!("{}.{ip}",prefix()));
        Ok(json!({"station":r.get::<_,i64>(29)?,"stored":r.get::<_,i64>(27)?,"deposits":serde_json::from_str::<Value>(&r.get::<_,String>(28)?).map_err(|_|rusqlite::Error::InvalidQuery)?,"pass_down":r.get::<_,u32>(25)?,"pass_up":r.get::<_,u32>(26)?,"exempt":r.get::<_,bool>(22)?,"effective_down":r.get::<_,u32>(23)?,"effective_up":r.get::<_,u32>(24)?,"hostname":hostname,"points":r.get::<_,i64>(20)?,"topup":r.get::<_,String>(21)?,"expiry":r.get::<_,i64>(17)?,"cap":r.get::<_,i64>(18)?,"kind":r.get::<_,String>(19)?,"ap":r.get::<_,bool>(16)?,"mac":r.get::<_,Option<String>>(12)?,"last_ip":r.get::<_,Option<String>>(13)?,"changed":r.get::<_,Option<i64>>(14)?,"ban":r.get::<_,Option<String>>(15)?,"seen":r.get::<_,i64>(9)?,"created":r.get::<_,i64>(10)?,"pauses":r.get::<_,i64>(11)?,"alias":r.get::<_,String>(7)?,"revision":r.get::<_,i64>(8)?,"client":r.get::<_,i64>(0)?,"ip":ip,"down":r.get::<_,u32>(2)?,"up":r.get::<_,u32>(3)?,
         "version":r.get::<_,i64>(4)?,"paused":r.get::<_,bool>(5)?,"remaining":r.get::<_,i64>(6)?}))
    })?.collect::<rusqlite::Result<Vec<_>>>()?;
    if is_directory {
        let more = rows.len() > 50;
        rows.truncate(50);
        return Ok(json!({"clients":rows,"more":more}));
    }
    Ok(
        json!({"recipients":shop::recipients(db,net,now)?,"gateway":format!("{}.1",prefix()),"transitions":transitions,"lab":net.lab,"held":hold,"wan":net.wan,"dns":net.dns,"applied":net.applied,
        "leases":net.leases.iter().map(|ip|format!("{}.{ip}",prefix())).collect::<Vec<_>>(),"clients":rows}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn directory_filters_before_paging() {
        let mut db = Connection::open_in_memory().unwrap();
        ledger::initialize(&mut db, 1).unwrap();
        db.execute_batch("WITH RECURSIVE users(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM users WHERE i<155) INSERT INTO customers(id,checkpoint,seen) SELECT printf('guest%d',i),0,i FROM users; UPDATE customers SET alias='Old name' WHERE id='guest1';").unwrap();
        let mut net = Network::default();
        net.bindings.insert(9, "guest1".into());
        net.leases.push(9);
        net.names.insert(9, "LabPhone".into());
        let read = |search: &str, presence: &str, page| {
            roster(
                &db,
                &net,
                2,
                Some(Directory {
                    search: search.into(),
                    group: "all".into(),
                    presence: presence.into(),
                    page,
                }),
            )
            .unwrap()
        };
        assert_eq!(read("", "any", 0)["more"], true);
        assert_eq!(read("", "any", 3)["clients"].as_array().unwrap().len(), 5);
        assert_eq!(read("old name", "any", 0)["clients"][0]["client"], 1);
        assert_eq!(
            read("labphone", "online", 0)["clients"][0]["alias"],
            "Old name"
        );
        assert_eq!(read("labphone", "offline", 0)["clients"], json!([]));
    }
    #[test]
    fn migration_and_limits() {
        let mut db = Connection::open_in_memory().unwrap();
        db.execute_batch(include_str!("../../../db/migrations/001_lab.sql"))
            .unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('before',0)")
            .unwrap();
        ledger::initialize(&mut db, 1).unwrap();
        db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('after',0)")
            .unwrap();
        let edit = |up| Limits {
            client: 1,
            down: 2222,
            exempt: None,
            up,
            version: 0,
        };
        assert_eq!(configure(&db, edit(0)), Err(Error::Invalid));
        configure(&db, edit(800)).unwrap();
        assert_eq!(configure(&db, edit(900)), Err(Error::Conflict));
        ledger::initialize(&mut db, 9).unwrap();
        let r = report(&db, &Network::default(), 10).unwrap();
        assert_eq!(r["clients"][1]["up"], 800);
        assert_eq!(r["clients"][0]["up"], 1000);
    }
}
