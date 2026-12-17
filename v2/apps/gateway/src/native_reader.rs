//! Signed native station payloads. The appliance never executes reader code.
use super::*;
use ring::signature::{ED25519, UnparsedPublicKey};
use sha2::{Digest, Sha256};
const LIMIT: usize = 1966080 + 108;

fn check(key: &[u8], data: &[u8]) -> Result<(u32, String)> {
    if data.len() < 1132
        || data.len() > LIMIT
        || &data[..4] != b"VX60"
        || data[108] != 0xe9
        || data[120..122] != [0, 0]
    {
        return Err(Error::Invalid);
    }
    let version = u32::from_le_bytes(data[4..8].try_into().unwrap());
    let size = u32::from_le_bytes(data[8..12].try_into().unwrap()) as usize;
    if version == 0 || size != data.len() - 108 || Sha256::digest(&data[108..])[..] != data[12..44]
    {
        return Err(Error::Invalid);
    }
    UnparsedPublicKey::new(&ED25519, key)
        .verify(&data[..44], &data[44..108])
        .map_err(|_| Error::Invalid)?;
    Ok((version, format!("{:x}", Sha256::digest(data))))
}
fn public() -> Result<Vec<u8>> {
    #[cfg(test)]
    if let Some(path) = std::env::var_os("VX_XTENSA_TEST") {
        return fs::read(PathBuf::from(path).join("reader.pub")).map_err(|_| Error::Invalid);
    }
    if !vm_disk::fixture() {
        return Err(Error::Invalid);
    }
    fs::read("/etc/vx-reader.pub").map_err(|_| Error::Invalid)
}
pub async fn upload(State(a): State<App>, h: HeaderMap, req: Request) -> Result<Json<Value>> {
    let key = auth::identity(&h, ADMIN_COOKIE)?;
    let first = key.clone();
    a.run(move |s, n| auth::authorized(&s.db, &first, n))
        .await?;
    let data = axum::body::to_bytes(req.into_body(), LIMIT)
        .await
        .map_err(|_| Error::Invalid)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &key, n)?;
        let (version, digest) = check(&public()?, &data)?;
        let file = s.proof.with_file_name("esp32.vxs");
        if file.exists() {
            let (old, hash) = check(&public()?, &fs::read(&file).map_err(|_| Error::Internal)?)?;
            if old > version || (old == version && hash != digest) {
                return Err(Error::Conflict);
            }
        }
        snapshots::atomic(&file, &data).map_err(|_| Error::Internal)?;
        shop::log(
            &s.db,
            n,
            "Owner",
            &format!("Verified ESP32 release {version}"),
            None,
        )?;
        Ok(Json(json!({"sequence":version,"digest":digest})))
    })
    .await
}
pub fn ready(db: &Connection, station: i64, key: &str) -> Result<String> {
    db.query_row("SELECT p.release FROM reader_plans p JOIN stations s ON p.station=s.id WHERE p.station=?1 AND s.reader_hash=?2 AND s.enabled AND json_extract(p.profile,'$.board')='ESP32' AND p.release IS NOT NULL AND NOT EXISTS(SELECT 1 FROM leases WHERE station=?1 AND closed IS NULL)",rusqlite::params![station,key],|r|r.get(0)).map_err(|_|Error::Unauthorized)
}
pub async fn download(State(a): State<App>, Path(id): Path<i64>, h: HeaderMap) -> Result<Vec<u8>> {
    let token = business::bearer(&h)?;
    a.run(move |s, _| {
        let release = ready(&s.db, id, &token)?;
        let data = fs::read(s.proof.with_file_name("esp32.vxs")).map_err(|_| Error::Invalid)?;
        let (seq, hash) = check(&public()?, &data)?;
        if release != format!("{seq}:{hash}") {
            return Err(Error::Conflict);
        }
        Ok(data)
    })
    .await
}

#[test]
fn signed_native_reader_only() {
    use ring::signature::{Ed25519KeyPair, KeyPair};
    let signer = Ed25519KeyPair::from_seed_unchecked(&[22; 32]).unwrap();
    let mut data = vec![0u8; 1132];
    data[..4].copy_from_slice(b"VX60");
    data[4] = 1;
    data[9] = 4;
    data[108] = 0xe9;
    let hash = Sha256::digest(&data[108..]);
    data[12..44].copy_from_slice(&hash);
    let signature = signer.sign(&data[..44]);
    data[44..108].copy_from_slice(signature.as_ref());
    let key = signer.public_key().as_ref();
    assert_eq!(check(key, &data).unwrap().0, 1);
    assert!(check(&[0; 32], &data).is_err());
    for i in [0, 4, 8, 12, 44, 108, 120, 1131] {
        data[i] ^= 1;
        assert!(check(key, &data).is_err());
        data[i] ^= 1;
    }
}
