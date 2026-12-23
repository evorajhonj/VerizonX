use super::*;
use std::io::{BufRead, BufReader};
use std::net::ToSocketAddrs;
use tokio_rustls::rustls::{
    self,
    pki_types::{CertificateDer, pem::PemObject},
};

const ASSET: &str = "VerizonX-v2-eee-i686.vxu";
const REPO: &str = "/evorajhonj/VerizonX/releases/";
const MAX: usize = 32 * 1024 * 1024;

fn redirect(url: &str) -> io::Result<(&str, &str)> {
    if !url
        .bytes()
        .all(|b| b.is_ascii_graphic() && !matches!(b, b'#' | b'\\'))
    {
        return Err(bad());
    }
    let raw = url.strip_prefix("https://").ok_or_else(bad)?;
    let (host, path) = raw.split_at(raw.find('/').ok_or_else(bad)?);
    match host {
        "github.com" => {
            let suffix = path
                .strip_prefix(REPO)
                .and_then(|x| x.strip_prefix("download/"))
                .ok_or_else(bad)?;
            let (tag, name) = suffix.split_once('/').ok_or_else(bad)?;
            if name != asset()
                || !tag.starts_with('v')
                || !tag
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"._+-".contains(&c))
            {
                return Err(bad());
            }
        }
        "release-assets.githubusercontent.com"
            if path.starts_with("/github-production-release-asset/") => {}
        _ => return Err(bad()),
    }
    Ok((host, path))
}

fn asset() -> &'static str {
    #[cfg(test)]
    if std::env::var_os("VX_CHECK_EEE_GITHUB").is_some() {
        return ab::ASSET;
    }
    if ab::enabled() { ab::ASSET } else { ASSET }
}
fn download() -> io::Result<Option<Vec<u8>>> {
    let mut roots = rustls::RootCertStore::empty();
    let certs =
        CertificateDer::pem_file_iter("/etc/ssl/certs/ca-certificates.crt").map_err(|_| bad())?;
    for cert in certs.flatten() {
        let _ = roots.add(cert);
    }
    let cfg = Arc::new(
        rustls::ClientConfig::builder_with_provider(Arc::new(
            rustls::crypto::ring::default_provider(),
        ))
        .with_safe_default_protocol_versions()
        .map_err(|_| bad())?
        .with_root_certificates(roots)
        .with_no_client_auth(),
    );
    let mut host = "github.com".to_string();
    let mut path = format!("{REPO}latest/download/{}", asset());
    if ab::test_channel() {
        path = format!("{REPO}download/v2.0.0-ab-test.62/{}", ab::ASSET);
    }
    let start = std::time::Instant::now();
    for _ in 0..4 {
        let socket = (host.as_str(), 443)
            .to_socket_addrs()?
            .filter(|a| a.is_ipv4())
            .take(3)
            .find_map(|addr| TcpStream::connect_timeout(&addr, Duration::from_secs(8)).ok())
            .ok_or_else(bad)?;
        socket.set_read_timeout(Some(Duration::from_secs(15)))?;
        socket.set_write_timeout(Some(Duration::from_secs(10)))?;
        let client =
            rustls::ClientConnection::new(cfg.clone(), host.clone().try_into().map_err(|_| bad())?)
                .map_err(|_| bad())?;
        let mut stream = rustls::StreamOwned::new(client, socket);
        write!(
            stream,
            "GET {path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: VerizonX-EEE/2\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n"
        )?;
        let mut reader = BufReader::new(stream);
        let mut headers = String::new();
        while !headers.ends_with("\r\n\r\n") {
            if headers.len() >= 32768
                || start.elapsed().as_secs() > 150
                || reader.by_ref().take(8192).read_line(&mut headers)? == 0
            {
                return Err(bad());
            }
        }
        let status = headers.split_whitespace().nth(1).ok_or_else(bad)?;
        let field = |name: &str| {
            headers
                .lines()
                .filter_map(|line| line.split_once(':'))
                .find(|(k, _)| k.eq_ignore_ascii_case(name))
                .map(|(_, v)| v.trim())
        };
        match status {
            "404" if host == "github.com" => return Ok(None),
            "301" | "302" | "303" | "307" | "308" => {
                let (h, p) = redirect(field("location").ok_or_else(bad)?)?;
                host = h.to_string();
                path = p.to_string();
            }
            "200" => {
                let size = field("content-length")
                    .and_then(|s| s.parse::<usize>().ok())
                    .ok_or_else(bad)?;
                if !(128..=MAX).contains(&size) || field("transfer-encoding").is_some() {
                    return Err(bad());
                }
                let mut bytes = vec![0; size];
                for chunk in bytes.chunks_mut(65536) {
                    if start.elapsed().as_secs() > 150 {
                        return Err(bad());
                    }
                    reader.read_exact(chunk)?;
                }
                return Ok(Some(bytes));
            }
            _ => return Err(bad()),
        }
    }
    Err(bad())
}

pub async fn stage(State(a): State<App>, req: Request) -> Result<Json<Value>> {
    let confirm = req.headers().get("x-confirm").and_then(|x| x.to_str().ok());
    let offline = confirm == Some("OFFLINE") && ab::enabled();
    if !vm_disk::appliance()
        || req.extensions().get::<Management>().is_none()
        || (!offline && confirm != Some("GITHUB"))
    {
        return Err(Error::Invalid);
    }
    let id = auth::identity(req.headers(), ADMIN_COOKIE)?;
    let check = id.clone();
    a.run(move |s, n| auth::authorized(&s.db, &check, n))
        .await?;
    static LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = LOCK.try_lock().map_err(|_| Error::Busy)?;
    let home = Disk::new("/etc/verizonx");
    let full = ab::enabled();
    let file = if full { "pending.vxb" } else { "pending.vxu" };
    if home.join(file).exists() {
        return Err(Error::Conflict);
    }
    let (_guard, bytes) = if offline {
        let body = tokio::time::timeout(Duration::from_secs(120), axum::body::to_bytes(req.into_body(), MAX))
            .await.map_err(|_| Error::Busy)?.map_err(|_| Error::Invalid)?;
        (_guard, Some(body.to_vec()))
    } else {
        // DNS and TLS run on blocking threads. A timed-out worker may finish later,
        // but cannot stage anything or allow another concurrent download.
        let worker = tokio::task::spawn_blocking(move || (_guard, download()));
        let (_guard, result) = tokio::time::timeout(Duration::from_secs(165), worker)
            .await
            .map_err(|_| Error::Outage)?
            .map_err(|_| Error::Internal)?;
        (_guard, result.map_err(|_| Error::Outage)?)
    };
    let Some(data) = bytes else {
        return Ok(Json(json!({"status":"missing"})));
    };
    let key = fs::read("/rom/etc/vx-update.pub").map_err(|_| Error::Internal)?;
    let seq = if full {
        ab::verify_full(&key, &data)
            .map_err(|_| Error::Invalid)?
            .sequence
    } else {
        verify(&key, &data, 0).map_err(|_| Error::Invalid)?.0
    };
    a.run(move |s, n| {
        auth::authorized(&s.db, &id, n)?;
        if seq
            <= (if full {
                ab::floor().map_err(|_| Error::Internal)?
            } else {
                state(home).map_err(|_| Error::Internal)?.0
            })
        {
            return Ok(Json(json!({"status":"current"})));
        }
        if home.join(file).exists() {
            return Err(Error::Conflict);
        }
        let db = s.proof.with_file_name("lab-v2.sqlite3");
        let available = fs::metadata(&db).map_err(|_| Error::Internal)?.len();
        let mut stat = std::mem::MaybeUninit::<libc::statvfs>::uninit();
        // SAFETY: constant NUL-terminated path and a writable output structure.
        if unsafe { libc::statvfs(c"/etc/verizonx".as_ptr(), stat.as_mut_ptr()) } != 0 {
            return Err(Error::Internal);
        }
        let st = unsafe { stat.assume_init() };
        if (st.f_bavail as u64) * (st.f_frsize as u64)
            < 2 * available + 3 * data.len() as u64 + 32 * 1024 * 1024
        {
            return Err(Error::Internal);
        }
        snapshots::atomic(&home.join(file), &data).map_err(|_| Error::Internal)?;
        note(
            home,
            if full { "firmware" } else { "app" },
            seq,
            if offline { "staged offline" } else { "staged from GitHub" },
            data.len(),
        );
        Ok(Json(json!({"status":"staged","sequence":seq})))
    })
    .await
}

#[test]
fn github_only() {
    assert!(redirect(&format!("https://github.com{REPO}download/v2.1/{ASSET}")).is_ok());
    assert!(redirect("https://release-assets.githubusercontent.com/github-production-release-asset/1/file?sig=abc").is_ok());
    for url in [
        "https://github.com/other/VerizonX/releases/download/v2/file",
        "https://github.com.evil/file",
        "http://github.com/file",
        "https://release-assets.githubusercontent.com@evil/file",
        "https://github.com/evorajhonj/VerizonX/releases/download/../file",
    ] {
        assert!(redirect(url).is_err())
    }
}

#[test]
#[ignore = "Network: check only the real public GitHub firmware asset"]
fn live_full_release() {
    assert_eq!(asset(), ab::ASSET);
    match download().unwrap() {
        None => println!("GitHub: no A/B asset in latest release"),
        Some(bytes) => {
            let key = fs::read(if ab::test_channel() {
                "../../artifacts/eee/ab-lab.pub"
            } else {
                "../../artifacts/eee/ota.pub"
            })
            .unwrap();
            let header = ab::verify_full(&key, &bytes).unwrap();
            if ab::test_channel() {
                assert_eq!(header.sequence, 62);
                snapshots::atomic(Disk::new("../../artifacts/eee/downloaded.vxb"), &bytes).unwrap();
            }
            println!("GitHub: verified firmware {}", header.sequence)
        }
    }
}
