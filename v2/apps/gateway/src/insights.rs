use super::*;
use rusqlite::params;
use serde::Deserialize;

pub fn interfaces() -> Value {
    let text = fs::read_to_string("/proc/net/dev").unwrap_or_default();
    let mut result = Vec::new();
    for line in text.lines() {
        let Some((name, fields)) = line.split_once(':') else {
            continue;
        };
        let name = name.trim();
        if !matches!(name, "vxwan0" | "vxlan0" | "eth0" | "eth1") {
            continue;
        }
        let cols: Vec<_> = fields.split_whitespace().collect();
        let number = |i: usize| cols.get(i)?.parse::<u64>().ok();
        if let (Some(rx), Some(tx)) = (number(0), number(8)) {
            result.push(json!({"name":name,"rx":rx,"tx":tx}));
        }
    }
    json!(result)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Filter {
    start: i64,
    end: i64,
    client: i64,
    station: i64,
    kind: String,
    channel: String,
    status: String,
    search: String,
    #[serde(default)]
    category: String,
    #[serde(default)]
    severity: String,
    page: i64,
    #[serde(default)]
    export: bool,
}
pub async fn query(
    State(app): State<App>,
    headers: HeaderMap,
    Json(f): Json<Filter>,
) -> Result<Json<Value>> {
    let key = auth::identity(&headers, ADMIN_COOKIE)?;
    app.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        report(&s.db, &f, n)
    })
    .await
    .map(Json)
}

fn report(db: &Connection, f: &Filter, n: i64) -> Result<Value> {
    if (f.export && f.page != 0)
        || f.start < 0
        || f.end <= f.start
        || f.end > 4102444800000
        || f.end - f.start > 366 * 86400000
        || f.client < 0
        || f.station < 0
        || !(0..=100000).contains(&f.page)
        || f.search.len() > 96
        || f.kind.len() > 24
        || f.channel.len() > 24
        || f.status.len() > 24
        || (!f.category.is_empty() || !f.severity.is_empty()) && f.kind != "Audit"
        || !matches!(
            f.category.as_str(),
            "" | "Security" | "Device" | "Voucher" | "Maintenance" | "Network" | "Operations"
        )
        || !matches!(f.severity.as_str(), "" | "Info" | "Warning" | "Error")
    {
        return Err(Error::Invalid);
    }
    let values = params![
        f.start,
        f.end,
        f.client,
        f.station,
        f.kind,
        f.channel,
        f.status,
        f.search,
        n,
        f.page * 100,
        if f.export { 2000 } else { 100 },
        f.category,
        f.severity
    ];
    // Never return cookie identities, lease tokens, voucher digests or event secrets.
    let mut stmt=db.prepare("WITH events AS (
 SELECT *, CASE
 WHEN detail LIKE 'Sign%' OR detail LIKE 'Account %' OR detail LIKE '%sign-in codes' OR detail LIKE 'Changed owner credentials' OR detail LIKE '%gateway #%' THEN 'Security'
 WHEN detail LIKE 'Voucher%' OR detail LIKE 'Revoked voucher%' THEN 'Voucher'
 WHEN actor='DHCP' OR detail LIKE 'Updated DHCP%' OR actor='Network' THEN 'Network'
 WHEN client IS NOT NULL THEN 'Device'
 WHEN actor='Scheduler' OR detail LIKE 'Backup %' OR detail LIKE '%snapshot%' OR detail LIKE 'Database %' THEN 'Maintenance'
 ELSE 'Operations' END category,
 CASE WHEN detail LIKE '%failed%' OR detail LIKE '%error:%' THEN 'Error'
 WHEN detail LIKE '%denied%' OR detail LIKE '%throttle%' OR detail LIKE 'Blocked%' OR detail LIKE '%rejected%' THEN 'Warning'
 ELSE 'Info' END severity
 FROM audit WHERE at>=?1 AND at<?2 AND ?5='Audit'
 ), records(at,ref,kind,channel,state,client,station,cents,seconds,expires,detail,category,severity) AS (
 SELECT created,'R'||r.rowid,'Sale',coalesce((SELECT CASE WHEN min(source)=max(source) THEN min(source) ELSE 'mixed' END FROM batches WHERE spent_on=r.lease),'legacy'),'Paid',b.client,r.station,r.cents,r.seconds,nullif(t.expiry,0),coalesce('Balance after: '||(t.balance/1000)||' s',''),'','' FROM receipts r LEFT JOIN sale_terms t ON t.lease=r.lease LEFT JOIN bandwidth b ON b.customer=r.customer WHERE created>=?1 AND created<?2
 UNION ALL SELECT used,'V'||v.id,'Redemption','voucher','Used',b.client,v.station,0,minutes*60,nullif(t.expiry,0),batch||coalesce(' · Balance after: '||(t.balance/1000)||' s',''),'','' FROM vouchers v LEFT JOIN voucher_terms t ON t.voucher=v.id LEFT JOIN bandwidth b ON b.customer=v.customer WHERE used>=?1 AND used<?2
 UNION ALL SELECT e.used,'S'||e.rowid,'Redemption','voucher','Used',b.client,v.station,0,v.minutes*60,nullif(e.expiry,0),v.batch||' · Voucher #'||v.id||' · Balance after: '||(e.balance/1000)||' s','','' FROM extra_claims e JOIN vouchers v ON v.id=e.voucher LEFT JOIN bandwidth b ON b.customer=e.customer WHERE e.used>=?1 AND e.used<?2
 UNION ALL SELECT issued,'V'||v.id,'Issue','voucher',CASE WHEN used IS NOT NULL THEN 'Used' WHEN revoked IS NOT NULL THEN 'Retired' WHEN expires<=?9 THEN 'Expired' ELSE 'Ready' END,b.client,v.station,0,minutes*60,expires,batch,'','' FROM vouchers v LEFT JOIN bandwidth b ON b.customer=v.customer WHERE issued>=?1 AND issued<?2
 UNION ALL SELECT closed,'L'||l.rowid,'Attempt','coin',outcome,b.client,l.station,0,0,NULL,'','','' FROM leases l LEFT JOIN bandwidth b ON b.customer=l.customer WHERE closed>=?1 AND closed<?2 AND outcome!='paid'
 UNION ALL SELECT created,'B'||x.rowid,'Deposit',x.source,CASE WHEN x.event IN (SELECT event FROM deposit_voids) THEN 'Voided' WHEN spent_on IS NULL THEN 'Stored' ELSE 'Applied' END,b.client,x.station,x.cents,x.seconds,NULL,coalesce((SELECT reason FROM deposit_voids WHERE event=x.event),''),'','' FROM batches x LEFT JOIN bandwidth b ON b.customer=x.customer WHERE created>=?1 AND created<?2
 UNION ALL SELECT t.at,'T'||t.id,'Transition','session',t.state,b.client,t.station,0,0,nullif(t.expiry,0),'Balance after: '||(t.balance/1000)||' s','','' FROM lifecycle t LEFT JOIN bandwidth b ON b.customer=t.customer WHERE t.at>=?1 AND t.at<?2
 UNION ALL SELECT e.at,'G'||e.id,'Grant',e.source,CASE WHEN e.seconds>0 THEN 'Granted' ELSE 'Deducted' END,b.client,e.station,0,e.seconds,nullif(e.expiry,0),'Balance after: '||(e.balance/1000)||' s','','' FROM time_entries e LEFT JOIN bandwidth b ON b.customer=e.customer WHERE e.at>=?1 AND e.at<?2
 UNION ALL SELECT at,'A'||id,'Audit',actor,'Logged',client,NULL,0,0,NULL,detail,category,severity FROM events WHERE (?12='' OR category=?12) AND (?13='' OR severity=?13)
 ), selected AS (SELECT * FROM records WHERE (?3=0 OR client=?3) AND (?4=0 OR station=?4) AND (?5='' OR kind=?5 OR (?5='Session' AND kind IN ('Sale','Grant','Redemption','Transition'))) AND (?6='' OR channel=?6) AND (?7='' OR state=?7) AND (?8='' OR instr(lower(ref||' '||detail||' '||channel),lower(?8))>0))
 , paid AS (SELECT at,channel,cents,seconds,station FROM selected WHERE kind='Sale'),
 products AS (SELECT seconds,cents,sum(cents) total,count(*) units FROM paid GROUP BY seconds,cents),
 ranked AS (SELECT *,row_number() OVER(ORDER BY total DESC,seconds,cents) ranking FROM products),
 buckets(axis,label,value,units) AS (
 SELECT 'channel',channel,sum(cents),count(*) FROM paid GROUP BY channel
 UNION ALL SELECT 'date',date(at/1000,'unixepoch','+8 hours'),sum(cents),count(*) FROM paid GROUP BY 2
 UNION ALL SELECT 'station','Station #'||station,sum(cents),count(*) FROM paid GROUP BY station
 UNION ALL SELECT 'product',CASE WHEN ranking>50 THEN 'Other products' ELSE printf('%g min · ₱%d.%02d',seconds/60.0,cents/100,cents%100) END,sum(total),sum(units) FROM ranked GROUP BY 2
 ),
 paged AS (SELECT * FROM selected ORDER BY at DESC,ref DESC,kind DESC LIMIT ?11 OFFSET ?10)
 SELECT 'summary',count(*),coalesce(sum(CASE WHEN kind='Sale' THEN cents ELSE 0 END),0),coalesce(sum(kind='Sale'),0),NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM selected
 UNION ALL SELECT 'group',axis,label,value,units,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL FROM buckets
 UNION ALL SELECT 'record',* FROM paged")?;
    let mut rows = stmt.query(values)?;
    let (mut count, mut gross, mut sales) = (0i64, 0i64, 0i64);
    let mut list = Vec::new();
    let mut groups = Vec::new();
    while let Some(row) = rows.next()? {
        match row.get::<_, String>(0)?.as_str() {
            "summary" => {
                count = row.get(1)?;
                gross = row.get(2)?;
                sales = row.get(3)?;
                if f.export && count > 2000 {
                    return Err(Error::Limited);
                }
                continue;
            }
            "group" => {
                groups.push(json!({"axis":row.get::<_,String>(1)?,"label":row.get::<_,String>(2)?,"cents":row.get::<_,i64>(3)?,"count":row.get::<_,i64>(4)?}));
                continue;
            }
            _ => {}
        }
        list.push(json!({"at":row.get::<_,i64>(1)?,"ref":row.get::<_,String>(2)?,"kind":row.get::<_,String>(3)?,"channel":row.get::<_,String>(4)?,"state":row.get::<_,String>(5)?,"client":row.get::<_,Option<i64>>(6)?,"station":row.get::<_,Option<i64>>(7)?,"cents":row.get::<_,i64>(8)?,"seconds":row.get::<_,i64>(9)?,"expires":row.get::<_,Option<i64>>(10)?,"detail":row.get::<_,String>(11)?,"category":row.get::<_,String>(12)?,"severity":row.get::<_,String>(13)?}));
    }
    Ok(json!({"groups":groups,"rows":list,"count":count,"gross":gross,"sales":sales}))
}
#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
pub fn check(db: &Connection) {
    let mut f = Filter {
        start: 0,
        end: 86400000,
        client: 0,
        station: 2,
        kind: String::new(),
        channel: String::new(),
        status: String::new(),
        search: String::new(),
        page: 0,
        category: String::new(),
        severity: String::new(),
        export: false,
    };
    let r = report(db, &f, 500).unwrap();
    assert_eq!(r["sales"], 1);
    assert_eq!(r["gross"], 500);
    f.kind = "Sale".into();
    f.channel = "remote".into();
    f.status = "Paid".into();
    let r = report(db, &f, 500).unwrap();
    assert_eq!(r["count"], 1);
    assert_eq!(r["rows"][0]["seconds"], 5400);
    f.end = 112;
    assert_eq!(report(db, &f, 500).unwrap()["count"], 0);
    f.end = 113;
    f.search = "' OR 1".into();
    assert_eq!(report(db, &f, 500).unwrap()["count"], 0);
    f.search.clear();
    f.station = 1;
    assert_eq!(report(db, &f, 500).unwrap()["count"], 0);
    f.end = 367 * 86400000;
    assert!(report(db, &f, 500).is_err());
}

#[test]
fn export_has_a_single_bounded_snapshot() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<2001) INSERT INTO audit(at,actor,detail) SELECT i,'Owner','Export test' FROM n").unwrap();
    let mut f = Filter {
        start: 1,
        end: 182,
        client: 0,
        station: 0,
        kind: "Audit".to_owned(),
        channel: "Owner".to_owned(),
        status: String::new(),
        search: "Export test".into(),
        page: 0,
        category: String::new(),
        severity: String::new(),
        export: false,
    };
    let rows = report(&db, &f, 3000).unwrap();
    assert_eq!(rows["count"], 181);
    assert_eq!(rows["rows"].as_array().unwrap().len(), 100);
    f.export = true;
    let rows = report(&db, &f, 3000).unwrap();
    assert_eq!(rows["rows"].as_array().unwrap().len(), 181);
    f.end = 2002;
    assert_eq!(report(&db, &f, 3000), Err(Error::Limited));
    db.execute_batch("INSERT INTO audit(at,actor,detail) VALUES(50,'Gateway','Sign-in denied'),(51,'Gateway','Sign in'),(2002,'Gateway','Sign-in denied')").unwrap();
    f.search.clear();
    f.channel.clear();
    f.category = "Security".into();
    f.severity = "Warning".into();
    let found = report(&db, &f, 3000).unwrap();
    assert_eq!(found["count"], 1);
    assert_eq!(found["rows"][0]["at"], 50);
    f.kind = "Sale".into();
    assert_eq!(report(&db, &f, 3000), Err(Error::Invalid));
}

#[test]
fn summaries_span_pages_and_exclude_non_sales() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('a',0);
        WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<125)
        INSERT INTO leases(id,station,customer,started,deadline,closed,outcome) SELECT 'x'||i,1,'a',1,2,2,'paid' FROM n;
        INSERT INTO receipts(lease,customer,station,cents,seconds,created)
        SELECT id,'a',1,100,60*rowid,57599900+rowid FROM leases;").unwrap();
    let mut f = Filter {
        start: 0,
        end: 86400000,
        client: 0,
        station: 0,
        kind: String::new(),
        channel: String::new(),
        status: String::new(),
        search: String::new(),
        page: 1,
        category: String::new(),
        severity: String::new(),
        export: false,
    };
    let report2 = report(&db, &f, 86400000).unwrap();
    assert_eq!(report2["rows"].as_array().unwrap().len(), 25);
    assert_eq!(report2["gross"], 12500);
    for axis in ["channel", "date", "product", "station"] {
        let g: Vec<_> = report2["groups"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["axis"] == axis)
            .collect();
        assert_eq!(
            g.iter().map(|r| r["cents"].as_i64().unwrap()).sum::<i64>(),
            12500
        );
        assert_eq!(
            g.iter().map(|r| r["count"].as_i64().unwrap()).sum::<i64>(),
            125
        );
        if axis == "date" {
            assert_eq!(g.len(), 2)
        }
        if axis == "product" {
            assert_eq!(g.len(), 51)
        }
    }
    f.page = 2;
    let empty = report(&db, &f, 86400000).unwrap();
    assert_eq!(empty["count"], 125);
    assert_eq!(empty["rows"], json!([]));
    f.station = 2;
    assert_eq!(report(&db, &f, 86400000).unwrap()["gross"], 0);
}

pub fn sample(db: &mut Connection, at: i64, n: i64, prev: &Value, current: &Value) -> Result<()> {
    let span = n - at;
    let tx = db.transaction()?;
    tx.execute(
        "DELETE FROM port_samples WHERE at<=?1 OR at>?2",
        params![n - 86400000, n],
    )?;
    if (300000..=360000).contains(&span) {
        for port in current.as_array().into_iter().flatten() {
            let Some(name) = port["name"].as_str() else {
                continue;
            };
            let Some(old) = prev
                .as_array()
                .into_iter()
                .flatten()
                .find(|p| p["name"] == name)
            else {
                continue;
            };
            let delta =
                |k: &str| i64::try_from(port[k].as_u64()?.checked_sub(old[k].as_u64()?)?).ok();
            if let (Some(rx), Some(sent)) = (delta("rx"), delta("tx")) {
                tx.execute(
                    "INSERT OR REPLACE INTO port_samples VALUES(?1,?2,?3,?4,?5)",
                    params![name, n, span, rx, sent],
                )?;
            }
        }
    }
    tx.commit()?;
    Ok(())
}
fn samples(db: &Connection, n: i64) -> Result<Value> {
    let mut q=db.prepare("SELECT name,at,span,rx,tx FROM port_samples WHERE at>?1 AND at<=?2 ORDER BY at DESC LIMIT 1152")?;
    let rows=q.query_map(params![n-86400000,n],|r|Ok(json!({"name":r.get::<_,String>(0)?,"at":r.get::<_,i64>(1)?,"span":r.get::<_,i64>(2)?,"rx":r.get::<_,i64>(3)?,"tx":r.get::<_,i64>(4)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({"now":n,"samples":rows}))
}
pub async fn history(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &id, n)?;
        samples(&s.db, n)
    })
    .await
    .map(Json)
}
#[test]
fn traffic_deltas_expire_and_skip_resets() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let counters = |v| json!([{"name":"vxwan0","rx":v,"tx":v}]);
    sample(&mut db, 0, 300000, &counters(10), &counters(110)).unwrap();
    sample(&mut db, 300000, 600000, &counters(110), &counters(1)).unwrap();
    sample(&mut db, 600000, 1000000, &counters(1), &counters(1000)).unwrap();
    ledger::initialize(&mut db, 1100000).unwrap();
    let rows = samples(&db, 1100000).unwrap();
    assert_eq!(rows["samples"].as_array().unwrap().len(), 1);
    assert_eq!(rows["samples"][0]["rx"], 100);
    sample(&mut db, 1100000, 90000000, &counters(1), &counters(100)).unwrap();
    assert_eq!(samples(&db, 90000000).unwrap()["samples"], json!([]));
}

#[test]
fn voucher_archive_filters_before_pagination() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,checkpoint) VALUES('device',0);
 WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<250)
 INSERT INTO vouchers(digest,minutes,issued,expires,batch) SELECT 'hidden-digest-'||i,30,i,CASE WHEN i=2 THEN 999 ELSE 2000 END,'run-01' FROM seq;
 UPDATE vouchers SET customer='device',used=700 WHERE id=1;
 UPDATE vouchers SET revoked=900 WHERE id=3;").unwrap();
    let mut f = Filter {
        start: 0,
        end: 1200,
        client: 0,
        station: 0,
        kind: "Issue".into(),
        channel: String::new(),
        status: "Ready".into(),
        search: "run-01".into(),
        page: 2,
        export: false,
        category: String::new(),
        severity: String::new(),
    };
    let rows = report(&db, &f, 1000).unwrap();
    assert_eq!(rows["count"], 247);
    assert_eq!(rows["rows"].as_array().unwrap().len(), 47);
    assert!(!rows.to_string().contains("hidden-digest"));
    f.page = 0;
    for (status, reference) in [("Expired", "V2"), ("Retired", "V3"), ("Used", "V1")] {
        f.status = status.into();
        assert_eq!(report(&db, &f, 1000).unwrap()["rows"][0]["ref"], reference);
    }
    f.kind = "Redemption".into();
    f.client = 1;
    let linked = report(&db, &f, 1000).unwrap();
    assert_eq!(linked["rows"][0]["at"], 700);
    assert_eq!(linked["gross"], 0);
    f.client = 2;
    assert_eq!(report(&db, &f, 1000).unwrap()["count"], 0);
}

#[test]
fn session_report_is_not_repriced_or_double_counted() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch("INSERT INTO customers(id,remaining,checkpoint,deadline_ms) VALUES('a',60000,1,80000);
 INSERT INTO leases(id,station,customer,started,deadline,closed,outcome) VALUES('k',1,'a',1,100,2,'paid');
 INSERT INTO receipts(lease,customer,station,cents,seconds,created) VALUES('k','a',1,500,3600,2);
 INSERT INTO sale_terms VALUES('k',80000,3600000);").unwrap();
    ledger::time_entry(&db, "a", 3, "Owner", -1).unwrap();
    db.execute("UPDATE customers SET deadline_ms=0,remaining=0", [])
        .unwrap();
    let f = Filter {
        start: 0,
        end: 100,
        client: 1,
        station: 1,
        kind: "Session".into(),
        channel: String::new(),
        status: String::new(),
        search: String::new(),
        page: 0,
        export: false,
        category: String::new(),
        severity: String::new(),
    };
    let r = report(&db, &f, 4).unwrap();
    assert_eq!(r["count"], 2);
    assert_eq!(r["gross"], 500);
    assert_eq!(r["sales"], 1);
    assert_eq!(r["rows"][0]["state"], "Deducted");
    assert_eq!(r["rows"][0]["seconds"], -60);
    assert_eq!(r["rows"][1]["expires"], 80000);
}
