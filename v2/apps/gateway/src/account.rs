use super::*;
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use rusqlite::params;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reset {
    username: String,
    key: String,
    password: String,
    challenge: Option<String>,
}
pub async fn recover(State(a): State<App>, Json(input): Json<Reset>) -> Result<Json<Value>> {
    a.run(move |s, n| reset(&mut s.db, n, input)).await?;
    Ok(Json(json!({"reset":true})))
}
fn reset(db: &mut Connection, n: i64, input: Reset) -> Result<()> {
    auth::check_window(db, n)?;
    if input.password.len() > 256
        || input.password.chars().count() < 15
        || input.password.trim().is_empty()
    {
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let challenge = auth::digest(input.challenge.as_deref().unwrap_or("").trim());
    let protected: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM owner WHERE password_hash LIKE 'codes:%')",
        [],
        |r| r.get(0),
    )?;
    let valid: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM owner,owner_recovery WHERE username=?1 AND digest=?2)
       AND (?3=0 OR ((SELECT count(*) FROM owner_codes WHERE pending_until IS NULL)>1
       AND EXISTS(SELECT 1 FROM owner_codes WHERE pending_until IS NULL AND digest=?4)))",
        params![
            input.username.trim(),
            auth::digest(input.key.trim()),
            protected,
            challenge
        ],
        |r| r.get(0),
    )?;
    if !valid {
        tx.execute("INSERT INTO attempts VALUES(?1)", [n])?;
        shop::log(&tx, n, "Gateway", "Owner recovery denied", None)?;
        tx.commit()?;
        return Err(Error::Unauthorized);
    }
    let hash = Argon2::default()
        .hash_password(input.password.as_bytes(), &SaltString::generate(&mut OsRng))
        .map_err(|_| Error::Internal)?
        .to_string();
    if protected {
        tx.execute("DELETE FROM owner_codes WHERE digest=?1", [challenge])?;
    }
    tx.execute(
        "UPDATE owner SET password_hash=?1",
        [if protected {
            format!("codes:{hash}")
        } else {
            hash
        }],
    )?;
    tx.execute_batch("DELETE FROM owner_recovery;DELETE FROM owner_codes WHERE pending_until IS NOT NULL;DELETE FROM logins WHERE NOT EXISTS(SELECT 1 FROM report_sessions r WHERE r.digest=logins.digest);")?;
    shop::log(
        &tx,
        n,
        "Owner",
        "Recovered owner credentials and revoked owner sessions",
        None,
    )?;
    tx.commit()?;
    Ok(())
}

pub fn device(h: &HeaderMap) -> String {
    let ua = h
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let pick = |options: &[(&str, &'static str)]| {
        options
            .iter()
            .find(|(s, _)| ua.contains(s))
            .map_or("Other", |(_, v)| *v)
    };
    let os = pick(&[
        ("Android", "Android"),
        ("iPhone", "iOS"),
        ("iPad", "iPadOS"),
        ("Windows", "Windows"),
        ("Macintosh", "Mac"),
        ("Linux", "Linux"),
    ]);
    let browser = pick(&[
        ("Edg", "Edge"),
        ("Firefox", "Firefox"),
        ("FxiOS", "Firefox"),
        ("Chrome", "Chrome"),
        ("CriOS", "Chrome"),
        ("Safari", "Safari"),
    ]);
    format!("{os} / {browser}")
}

pub async fn read(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s,n|{
  auth::authorized(&s.db,&id,n)?;
  let (name,enabled,left):(String,bool,i64)=s.db.query_row("SELECT username,password_hash LIKE 'codes:%',(SELECT count(*) FROM owner_codes WHERE pending_until IS NULL) FROM owner",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
  let mut stmt=s.db.prepare("SELECT at,detail FROM audit WHERE actor='Owner' AND (detail LIKE 'Sign in%' OR detail LIKE 'Account created%') ORDER BY id DESC LIMIT 20")?;
  let history=stmt.query_map([],|r|Ok(json!({"at":r.get::<_,i64>(0)?,"detail":r.get::<_,String>(1)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
  let retention:i64=s.db.query_row("SELECT days FROM activity_retention",[],|r|r.get(0))?;
  let limits=s.db.query_row("SELECT failures,seconds,revision FROM login_limits WHERE id=1",[],|r|Ok(json!({"failures":r.get::<_,i64>(0)?,"seconds":r.get::<_,i64>(1)?,"revision":r.get::<_,i64>(2)?})))?;
  Ok(Json(json!({"limits":limits,"retention":retention,"name":name,"enabled":enabled,"left":left,"history":history})))
 }).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Change {
    action: String,
    limits: Option<Limits>,
    current: String,
    username: Option<String>,
    password: Option<String>,
    confirm: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Limits {
    failures: i64,
    seconds: i64,
    revision: i64,
}
pub async fn write(
    State(a): State<App>,
    h: HeaderMap,
    Json(c): Json<Change>,
) -> Result<Json<Value>> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| change(&mut s.db, &id, n, c))
        .await
        .map(Json)
}
fn change(db: &mut Connection, id: &str, n: i64, c: Change) -> Result<Value> {
    auth::authorized(db, id, n)?;
    auth::check_window(db, n)?;
    let hash: String = db.query_row("SELECT password_hash FROM owner", [], |r| r.get(0))?;
    let raw = hash.strip_prefix("codes:").unwrap_or(&hash);
    let protected = raw != hash;
    let parsed = PasswordHash::new(raw).map_err(|_| Error::Internal)?;
    if c.current.len() > 256
        || Argon2::default()
            .verify_password(c.current.as_bytes(), &parsed)
            .is_err()
    {
        db.execute("INSERT INTO attempts VALUES(?1)", [n])?;
        shop::log(db, n, "Owner", "Account change denied", None)?;
        return Err(Error::Invalid);
    }
    let tx = db.transaction()?;
    let mut reply = json!({"ok":true});
    let event = match c.action.as_str() {
        "limits" => {
            let p = c.limits.ok_or(Error::Invalid)?;
            if !(3..=5).contains(&p.failures) || !(60..=900).contains(&p.seconds) {
                return Err(Error::Invalid);
            }
            if tx.execute("UPDATE login_limits SET failures=?1,seconds=?2,revision=revision+1 WHERE id=1 AND revision=?3",params![p.failures,p.seconds,p.revision])?!=1{return Err(Error::Conflict)}
            "Updated sign-in failure limit and lockout window"
        }
        "prepare" => {
            tx.execute(
                "DELETE FROM owner_codes WHERE pending_until IS NOT NULL",
                [],
            )?;
            let codes: Vec<String> = (0..21).map(|_| random_id()[..32].to_owned()).collect();
            for code in &codes {
                tx.execute(
                    "INSERT INTO owner_codes VALUES(?1,?2)",
                    params![auth::digest(code), n + 600000],
                )?;
            }
            reply = json!({"codes":codes});
            "Prepared sign-in codes"
        }
        "activate" => {
            let proof = auth::digest(c.confirm.as_deref().unwrap_or("").trim());
            if tx.execute("DELETE FROM owner_codes WHERE digest=?1 AND pending_until BETWEEN ?2 AND ?2+600000",params![proof,n])?!=1{return Err(Error::Conflict)}
            tx.execute("DELETE FROM owner_codes WHERE pending_until IS NULL", [])?;
            if tx.execute("UPDATE owner_codes SET pending_until=NULL", [])? != 20 {
                return Err(Error::Conflict);
            }
            tx.execute(
                "UPDATE owner SET password_hash=?1",
                [format!("codes:{raw}")],
            )?;
            "Activated sign-in codes"
        }
        "disable" if protected => {
            tx.execute("DELETE FROM owner_codes", [])?;
            tx.execute("UPDATE owner SET password_hash=?1", [raw])?;
            "Disabled sign-in codes"
        }
        "recovery" => {
            let key = random_id();
            tx.execute(
                "INSERT OR REPLACE INTO owner_recovery VALUES(1,?1)",
                [auth::digest(&key)],
            )?;
            reply = json!({"key":key});
            "Replaced offline owner recovery key"
        }
        "credentials" => {
            tx.execute("DELETE FROM owner_recovery", [])?;
            let name = c.username.as_deref().unwrap_or("").trim();
            let password = c.password.unwrap_or_default();
            if name.is_empty()
                || name.len() > 48
                || !name
                    .bytes()
                    .all(|v| v.is_ascii_alphanumeric() || b"._-".contains(&v))
                || password.len() > 256
                || password.chars().count() < 15
                || password.trim().is_empty()
            {
                return Err(Error::Invalid);
            }
            let new = Argon2::default()
                .hash_password(password.as_bytes(), &SaltString::generate(&mut OsRng))
                .map_err(|_| Error::Internal)?
                .to_string();
            if tx.execute("UPDATE owner SET username=?1,password_hash=?2 WHERE NOT EXISTS(SELECT 1 FROM reporters WHERE username=?1 COLLATE NOCASE)",params![name,if protected{format!("codes:{new}")}else{new}])?!=1{return Err(Error::Conflict)}
            tx.execute(
                "DELETE FROM owner_codes WHERE pending_until IS NOT NULL",
                [],
            )?;
            "Changed owner credentials"
        }
        "revoke" => "Signed out other owner sessions",
        _ => return Err(Error::Invalid),
    };
    if c.action != "prepare" {
        tx.execute("DELETE FROM logins WHERE digest<>?1 AND NOT EXISTS(SELECT 1 FROM report_sessions r WHERE r.digest=logins.digest)",[id])?;
    }
    shop::log(&tx, n, "Owner", event, None)?;
    tx.commit()?;
    Ok(reply)
}

#[test]
fn sign_in_codes_and_account_lifecycle() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("setup");
    let proof = random_id();
    std::fs::write(&path, &proof).unwrap();
    let pass = random_id();
    let login = |setup_code, challenge| auth::Credentials {
        username: "owner".into(),
        password: pass.clone(),
        device: "Linux / Firefox".into(),
        setup_code,
        challenge,
    };
    let id = auth::digest(&auth::login(&mut db, &path, login(Some(proof), None), 5).unwrap());
    let op = |a: &str| Change {
        action: a.into(),
        current: pass.clone(),
        password: None,
        username: None,
        limits: None,
        confirm: None,
    };
    assert_eq!(
        change(&mut db, "unknown", 6, op("prepare")),
        Err(Error::Unauthorized)
    );
    let codes = change(&mut db, &id, 7, op("prepare")).unwrap();
    let code = |i: usize| Some(codes["codes"][i].as_str().unwrap().to_string());
    assert_eq!(
        change(
            &mut db,
            &id,
            600008,
            Change {
                confirm: code(0),
                ..op("activate")
            }
        ),
        Err(Error::Conflict)
    );
    change(
        &mut db,
        &id,
        8,
        Change {
            confirm: code(0),
            ..op("activate")
        },
    )
    .unwrap();
    for value in [None, code(0)] {
        assert_eq!(
            auth::login(&mut db, &path, login(None, value), 9),
            Err(Error::Unauthorized)
        )
    }
    let second = auth::digest(&auth::login(&mut db, &path, login(None, code(1)), 10).unwrap());
    assert_eq!(
        auth::login(&mut db, &path, login(None, code(1)), 11),
        Err(Error::Unauthorized)
    );
    let new = random_id();
    change(
        &mut db,
        &id,
        12,
        Change {
            username: Some("newname".into()),
            password: Some(new.clone()),
            ..op("credentials")
        },
    )
    .unwrap();
    assert!(auth::authorized(&db, &second, 13).is_err());
    let next = |challenge| auth::Credentials {
        username: "newname".into(),
        password: new.clone(),
        ..login(None, challenge)
    };
    assert_eq!(
        auth::login(&mut db, &path, next(None), 14),
        Err(Error::Unauthorized)
    );
    auth::login(&mut db, &path, next(code(2)), 15).unwrap();
    change(
        &mut db,
        &id,
        16,
        Change {
            current: new.clone(),
            ..op("disable")
        },
    )
    .unwrap();
    auth::login(&mut db, &path, next(None), 17).unwrap();
}

#[test]
fn lockout_obeys_saved_window_and_releases_exactly_at_boundary() {
    let mut db = Connection::open_in_memory().unwrap();
    ledger::initialize(&mut db, 0).unwrap();
    db.execute_batch(
        "UPDATE login_limits SET failures=3,seconds=120;INSERT INTO attempts VALUES(5),(10),(20);",
    )
    .unwrap();
    assert_eq!(auth::check_window(&db, 120004), Err(Error::Limited));
    assert!(auth::check_window(&db, 120005).is_ok());
}
