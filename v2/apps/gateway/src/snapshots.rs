use super::*;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::path::Path as Disk;

#[derive(Default, Serialize, Deserialize)]
pub struct Schedule {
    pub hours: u16,
    #[serde(default = "keep")]
    pub keep: usize,
    next: i64,
    pub copies: Vec<(String, String)>,
}
fn keep() -> usize {
    7
}
fn path(s: &Store) -> PathBuf {
    s.proof.with_file_name("schedule.json")
}
pub fn read(s: &Store) -> Result<Schedule> {
    match fs::read(path(s)) {
        Ok(data) => serde_json::from_slice(&data).map_err(|_| Error::Internal),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Schedule {
            keep: 7,
            ..Default::default()
        }),
        _ => Err(Error::Internal),
    }
}
pub fn atomic(dst: &Disk, data: &[u8]) -> std::io::Result<()> {
    let tmp = dst.with_extension(random_id());
    let mut f = fs::File::create_new(&tmp)?;
    f.write_all(data)?;
    f.sync_all()?;
    fs::rename(tmp, dst)?;
    #[cfg(unix)]
    fs::File::open(dst.parent().unwrap())?.sync_all()?;
    Ok(())
}
fn save(s: &Store, p: &Schedule) -> Result<()> {
    atomic(
        &path(s),
        &serde_json::to_vec(p).map_err(|_| Error::Internal)?,
    )
    .map_err(|_| Error::Internal)
}
pub fn schedule(s: &Store, now: i64, hours: u16) -> Result<()> {
    configure(s, now, hours, None)
}
pub fn configure(s: &Store, now: i64, hours: u16, retain: Option<usize>) -> Result<()> {
    if !matches!(hours, 0 | 1 | 6 | 12 | 24) {
        return Err(Error::Invalid);
    }
    let mut p = read(s)?;
    if let Some(keep) = retain {
        if !(1..=30).contains(&keep) {
            return Err(Error::Invalid);
        }
        p.keep = keep;
    }
    p.hours = hours;
    p.next = now + i64::from(hours) * 3600000;
    save(s, &p)
}
pub fn tick(s: &mut Store, n: i64) -> Result<()> {
    let mut p = read(s)?;
    if p.hours == 0 || p.next > n {
        return Ok(());
    }
    perform(s, n, &mut p, false)
}
pub fn calendar_copy(s: &mut Store, n: i64) -> Result<()> {
    let mut p = read(s)?;
    perform(s, n, &mut p, true)
}
fn perform(s: &mut Store, n: i64, p: &mut Schedule, calendar: bool) -> Result<()> {
    let copy = match controls::backup(s, n) {
        Err(Error::Busy) if !calendar => return Ok(()),
        other => other?,
    };
    let item = |key: &str| copy[key].as_str().unwrap().to_owned();
    p.copies.insert(0, (item("file"), item("sha")));
    if !calendar {
        p.next = n + i64::from(p.hours) * 3600000;
    }
    let excess = p.copies.split_off(p.keep.clamp(1, 30).min(p.copies.len()));
    save(s, p)?;
    for (file, _) in excess {
        if file.starts_with("vx-") && file.ends_with(".sqlite3") && !file.contains(['/', '\\']) {
            let _ = fs::remove_file(s.proof.with_file_name("backups").join(file));
        }
    }
    Ok(())
}

// Authenticate before receiving a potentially large body, and again at commit.
pub async fn upload(
    State(a): State<App>,
    Path(kind): Path<String>,
    req: Request,
) -> Result<Json<Value>> {
    let key = auth::identity(req.headers(), ADMIN_COOKIE)?;
    let k = key.clone();
    a.run(move |s, n| auth::authorized(&s.db, &k, n)).await?;
    let confirm = req
        .headers()
        .get("x-confirm")
        .and_then(|x| x.to_str().ok())
        .unwrap_or_default()
        .to_owned();
    let body = axum::body::to_bytes(req.into_body(), 64 * 1024 * 1024)
        .await
        .map_err(|_| Error::Invalid)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        let home = s
            .proof
            .parent()
            .and_then(Disk::parent)
            .ok_or(Error::Internal)?;
        if kind == "restore" {
            use sha2::Digest;
            if !body.starts_with(b"SQLite format 3\0")
                || format!("{:x}", sha2::Sha256::digest(&body)) != confirm
            {
                return Err(Error::Invalid);
            }
            let temp = home.join(random_id());
            fs::create_dir(&temp).map_err(|_| Error::Internal)?;
            let source = temp.join("input");
            let result: Result<()> = (|| {
                atomic(&source, &body).map_err(|_| Error::Internal)?;
                controls::restore(temp.clone(), source.clone(), &confirm)?;
                let ready = temp.join(".verizonx-v2-lab/lab-v2.sqlite3");
                atomic(
                    &home.join("pending-restore"),
                    &fs::read(ready).map_err(|_| Error::Internal)?,
                )
                .map_err(|_| Error::Internal)?;
                Ok(())
            })();
            let _ = fs::remove_dir_all(temp);
            result?;
        } else if kind == "firmware" && confirm == "INSTALL" {
            #[cfg(all(feature = "vm-router", target_os = "linux"))]
            crate::update::firmware(home, &body).map_err(|_| Error::Invalid)?;
            #[cfg(not(all(feature = "vm-router", target_os = "linux")))]
            return Err(Error::Invalid);
        } else if kind == "ota" && confirm == "INSTALL" {
            #[cfg(all(feature = "vm-router", target_os = "linux"))]
            crate::update::queue(home, &body).map_err(|_| Error::Invalid)?;
            #[cfg(not(all(feature = "vm-router", target_os = "linux")))]
            return Err(Error::Invalid);
        } else {
            return Err(Error::Invalid);
        }
        shop::log(
            &s.db,
            n,
            "Owner",
            &format!("Staged {kind} · {} bytes", body.len()),
            None,
        )?;
        Ok(Json(json!({"staged":true})))
    })
    .await
}
