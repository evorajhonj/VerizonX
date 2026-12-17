use super::*;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Order {
    action: String,
    confirm: String,
}

pub fn available() -> bool {
    #[cfg(all(feature = "vm-router", target_os = "linux"))]
    {
        std::env::var("VX_VM").as_deref() == Ok("1") && vm_disk::fixture()
    }
    #[cfg(not(all(feature = "vm-router", target_os = "linux")))]
    {
        false
    }
}

fn guard(db: &Connection, order: &Order) -> Result<bool> {
    let reboot = match (order.action.as_str(), order.confirm.as_str()) {
        ("reboot", "REBOOT") => true,
        ("shutdown", "SHUTDOWN") => false,
        _ => return Err(Error::Invalid),
    };
    if db.query_row(
        "SELECT EXISTS(SELECT 1 FROM leases WHERE closed IS NULL)",
        [],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(Error::Busy);
    }
    Ok(reboot)
}

pub async fn submit(
    State(app): State<App>,
    headers: HeaderMap,
    Json(order): Json<Order>,
) -> Result<Json<Value>> {
    let key = auth::identity(&headers, ADMIN_COOKIE)?;
    app.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        if !available() {
            return Err(Error::Invalid);
        }
        let reboot = guard(&s.db, &order)?;
        let tx = s.db.transaction()?;
        tx.execute("INSERT INTO stopping VALUES(1)", [])
            .map_err(|_| Error::Busy)?;
        shop::log(
            &tx,
            n,
            "Owner",
            if reboot {
                "VM reboot requested"
            } else {
                "VM shutdown requested"
            },
            None,
        )?;
        tx.commit()?;
        if !dispatch(reboot) {
            s.db.execute("DELETE FROM stopping", [])?;
            shop::log(&s.db, n, "System", "VM power request failed", None)?;
            return Err(Error::Internal);
        }
        Ok(json!({"accepted":true}))
    })
    .await
    .map(Json)
}

#[cfg(all(feature = "vm-router", target_os = "linux"))]
pub(crate) fn dispatch(reboot: bool) -> bool {
    net_lab::appliance::power(reboot).is_ok()
}
#[cfg(not(all(feature = "vm-router", target_os = "linux")))]
pub(crate) fn dispatch(_: bool) -> bool {
    false
}

#[cfg(any(test, all(feature = "vm-router", target_os = "linux")))]
pub fn checks(db: &mut Connection) {
    let mut order = Order {
        action: "shutdown".into(),
        confirm: "REBOOT".into(),
    };
    assert_eq!(guard(db, &order), Err(Error::Invalid));
    order.confirm = "SHUTDOWN".into();
    assert_eq!(guard(db, &order), Ok(false));
    order.action = "reboot".into();
    order.confirm = "REBOOT".into();
    assert_eq!(guard(db, &order), Ok(true));
    let tx = db.transaction().unwrap();
    tx.execute("INSERT INTO leases(id,station,customer,started,deadline) VALUES ('testpower',1,'a',1,1000)",[]).unwrap();
    assert_eq!(guard(&tx, &order), Err(Error::Busy));
}
