use crate::{Error, Result, random_id};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::http::{HeaderMap, header};
use rand::rngs::OsRng;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::path::Path;

pub fn digest(token: &str) -> String {
    format!("{:x}", Sha256::digest(token.as_bytes()))
}

pub fn identity(h: &HeaderMap, name: &str) -> Result<String> {
    let cookie = h
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let token = cookie
        .split(';')
        .filter_map(|s| s.trim().split_once('='))
        .find(|(k, _)| *k == name)
        .map(|(_, v)| v)
        .filter(|v| v.len() == 64 && v.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(Error::Unauthorized)?;
    Ok(digest(token))
}

pub fn ready(db: &Connection) -> Result<bool> {
    Ok(db.query_row("SELECT EXISTS(SELECT 1 FROM owner)", [], |r| r.get(0))?)
}

pub fn authorized(db: &Connection, hash: &str, now: i64) -> Result<()> {
    let ok: bool = db.query_row(
        "SELECT EXISTS(SELECT 1 FROM logins WHERE digest=?1 AND expires>?2 AND NOT EXISTS(SELECT 1 FROM report_sessions WHERE digest=?1))",
        params![hash, now],
        |r| r.get(0),
    )?;
    if !ok {
        return Err(Error::Unauthorized);
    }
    Ok(())
}

#[derive(Deserialize)]
pub struct Credentials {
    pub username: String,
    pub password: String,
    pub challenge: Option<String>,
    #[serde(skip)]
    pub device: String,
    pub setup_code: Option<String>,
}

pub fn check_window(db: &Connection, now: i64) -> Result<()> {
    let (count, seconds): (i64, i64) = db.query_row(
        "SELECT failures,seconds FROM login_limits WHERE id=1",
        [],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    db.execute(
        "DELETE FROM attempts WHERE at<=?1",
        [now.saturating_sub(seconds * 1000)],
    )?;
    let failures: i64 = db.query_row("SELECT count(*) FROM attempts", [], |r| r.get(0))?;
    if failures >= count {
        return Err(Error::Limited);
    }
    Ok(())
}
pub fn login(db: &mut Connection, proof: &Path, c: Credentials, now: i64) -> Result<String> {
    login_inner(db, proof, c, now, false)
}
pub(crate) fn login_inner(db: &mut Connection, proof: &Path, c: Credentials, now: i64, private_setup: bool) -> Result<String> {
    let username = c.username.trim();
    if username.is_empty() || username.len() > 48 || c.password.len() > 256 {
        return Err(Error::Invalid);
    }
    check_window(db, now)?;
    let owner = db
        .query_row("SELECT username,password_hash FROM owner", [], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .optional()?;
    let first = owner.is_none();
    let mut new_hash = None;
    let mut reporter = false;
    let mut consume = None;
    let ok = match (owner, c.setup_code) {
        (None, code) if private_setup || code.is_some() => {
            if c.password.chars().count() < 15
                || c.password.trim().is_empty()
                || !username
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
            {
                return Err(Error::Invalid);
            }
            let allowed = if private_setup {
                code.is_none()
            } else {
                let expected = std::fs::read_to_string(proof).map_err(|_| Error::Internal)?;
                expected.len() == 64 && digest(&code.unwrap_or_default()) == digest(&expected)
            };
            if allowed {
                new_hash = Some(
                    Argon2::default()
                        .hash_password(c.password.as_bytes(), &SaltString::generate(&mut OsRng))
                        .map_err(|_| Error::Internal)?
                        .to_string(),
                );
                true
            } else {
                false
            }
        }
        (Some((name, hash)), None) => {
            let other: Option<String> = db
                .query_row(
                    "SELECT password_hash FROM reporters WHERE username=?1",
                    [username],
                    |r| r.get(0),
                )
                .optional()?;
            reporter = other.is_some() && name != username;
            let hash = if reporter {
                other.unwrap_or_default()
            } else {
                hash
            };
            let protected = !reporter && hash.starts_with("codes:");
            if protected {
                let key = digest(c.challenge.as_deref().unwrap_or("").trim());
                if db.query_row("SELECT EXISTS(SELECT 1 FROM owner_codes WHERE digest=?1 AND pending_until IS NULL)",[&key],|r|r.get::<_,bool>(0))? {
                    consume=Some(key);
                }
            }
            let parsed = PasswordHash::new(hash.strip_prefix("codes:").unwrap_or(&hash))
                .map_err(|_| Error::Internal)?;
            let verified = Argon2::default()
                .verify_password(c.password.as_bytes(), &parsed)
                .is_ok();
            verified && (reporter || name == username) && (!protected || consume.is_some())
        }
        _ => false,
    };
    if !ok {
        crate::shop::log(db, now, "Gateway", "Sign-in denied", None)?;
        db.execute("INSERT INTO attempts VALUES(?1)", [now])?;
        return Err(Error::Unauthorized);
    }
    let token = random_id();
    let tx = db.transaction()?;
    if let Some(code) = consume
        && tx.execute(
            "DELETE FROM owner_codes WHERE digest=?1 AND pending_until IS NULL",
            [code],
        )? != 1
    {
        return Err(Error::Unauthorized);
    }
    if let Some(hash) = new_hash {
        tx.execute("INSERT INTO owner VALUES(1,?1,?2)", params![username, hash])?;
    }
    if !reporter {
        tx.execute("DELETE FROM attempts", [])?;
    }
    tx.execute("DELETE FROM logins WHERE expires<=?1", [now])?;
    tx.execute(
        "INSERT INTO logins VALUES(?1,?2)",
        params![digest(&token), now + 8 * 3600000],
    )?;
    if reporter {
        tx.execute(
            "INSERT INTO report_sessions VALUES(?1,?2)",
            params![digest(&token), username],
        )?;
    }
    let actor = if reporter {
        format!("Viewer: {username}")
    } else {
        "Owner".into()
    };
    crate::shop::log(
        &tx,
        now,
        &actor,
        &format!(
            "{} · {}",
            if first { "Account created" } else { "Sign in" },
            c.device
        ),
        None,
    )?;
    tx.commit()?;
    if first {
        let _ = std::fs::remove_file(proof);
    }
    Ok(token)
}
