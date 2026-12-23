use super::*;
use std::io;
use tokio_rustls::{
    TlsAcceptor,
    rustls::{
        ServerConfig,
        pki_types::{CertificateDer, PrivatePkcs8KeyDer},
    },
};

fn config(home: &std::path::Path) -> io::Result<TlsAcceptor> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let path = home.join("management.der");
    if !path.try_exists()? {
        // Older ESP32 mbedTLS checks the literal host against dNSName, rustls uses iPAddress.
        let mut names=vec!["10.15.0.1".to_owned()];
        if vm_disk::appliance() { names.push(net_lab::portal_ip()); }
        let mut params = rcgen::CertificateParams::new(names)
            .map_err(io::Error::other)?;
        params.subject_alt_names.push(rcgen::SanType::DnsName(
            "10.15.0.1".try_into().map_err(io::Error::other)?,
        ));
        let key_pair = rcgen::KeyPair::generate().map_err(io::Error::other)?;
        let cert = rcgen::CertifiedKey {
            cert: params.self_signed(&key_pair).map_err(io::Error::other)?,
            key_pair,
        };

        let key = cert.key_pair.serialize_der();
        let temp = home.join(random_id());
        let mut f = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o600)
            .open(&temp)?;
        f.write_all(&(key.len() as u32).to_be_bytes())?;
        f.write_all(&key)?;
        f.write_all(cert.cert.der())?;
        f.sync_all()?;
        fs::rename(temp, &path)?;
    }
    let data = fs::read(path)?;
    let invalid = || io::Error::other("invalid management identity");
    let len = u32::from_be_bytes(data.get(..4).ok_or_else(invalid)?.try_into().unwrap()) as usize;
    let (key, der) = data[4..].split_at_checked(len).ok_or_else(invalid)?;
    fs::write(home.join("reader-cert.der"), der)?;
    use sha2::Digest;
    fs::write(
        home.join("management.sha256"),
        format!("{:x}\n", sha2::Sha256::digest(der)),
    )?;
    acceptor(key, der)
}

#[cfg(feature="appliance")]
fn mobile_config(home: &std::path::Path, address: &str) -> io::Result<TlsAcceptor> {
    use rcgen::{CertificateParams, KeyPair, DnType, IsCa, BasicConstraints, KeyUsagePurpose, ExtendedKeyUsagePurpose};
    use sha2::Digest;
    use time::{Duration, OffsetDateTime};
    let ip = address.parse::<std::net::Ipv4Addr>().map_err(io::Error::other)?;
    let path = home.join(format!("mobile-{ip}.identity"));
    let now = OffsetDateTime::now_utc().max(rcgen::date_time_ymd(2026, 12, 1));
    let mut saved = match fs::read(&path) {
        Ok(data) => data,
        Err(e) if e.kind()==io::ErrorKind::NotFound => Vec::new(),
        Err(e) => return Err(e),
    };
    let invalid = || io::Error::other("invalid mobile identity");
    if saved.is_empty() || i64::from_be_bytes(saved.get(..8).ok_or_else(invalid)?.try_into().unwrap()) <= now.unix_timestamp() {
        let mut ca = CertificateParams::default();
        ca.is_ca = IsCa::Ca(BasicConstraints::Constrained(0));
        ca.distinguished_name.push(DnType::CommonName, format!("VerizonX {} {}", ip, &random_id()[..10]));
        ca.key_usages = vec![KeyUsagePurpose::KeyCertSign, KeyUsagePurpose::CrlSign];
        ca.not_before = now - Duration::days(14);
        ca.not_after = now + Duration::days(780);
        let issuer = KeyPair::generate().map_err(io::Error::other)?;
        let root = ca.self_signed(&issuer).map_err(io::Error::other)?;
        let mut params = CertificateParams::new(vec![ip.to_string()]).map_err(io::Error::other)?;
        params.distinguished_name.push(DnType::CommonName, ip.to_string());
        params.not_before = now - Duration::days(14);
        params.not_after = now + Duration::days(779);
        params.key_usages = vec![KeyUsagePurpose::DigitalSignature];
        params.extended_key_usages = vec![ExtendedKeyUsagePurpose::ServerAuth];
        let leaf = KeyPair::generate().map_err(io::Error::other)?;
        let cert = params.signed_by(&leaf, &root, &issuer).map_err(io::Error::other)?;
        // Only one leaf is issued; the signing key is never persisted.
        drop(issuer);
        saved = (now + Duration::days(775)).unix_timestamp().to_be_bytes().to_vec();
        for item in [leaf.serialize_der(),cert.der().to_vec(),root.der().to_vec()] {
            saved.extend_from_slice(&(item.len() as u32).to_be_bytes());
            saved.extend_from_slice(&item);
        }
        snapshots::atomic(&path, &saved)?;
    }
    let mut parts = saved.get(8..).ok_or_else(invalid)?;
    let mut next = || -> io::Result<&[u8]> {
        let len = u32::from_be_bytes(parts.get(..4).ok_or_else(invalid)?.try_into().unwrap()) as usize;
        let (item, rest) = parts[4..].split_at_checked(len).ok_or_else(invalid)?;
        parts = rest;
        Ok(item)
    };
    let tls = acceptor(next()?, next()?)?;
    let root = next()?;
    snapshots::atomic(&home.join("mobile-ca.crt"),root)?;
    snapshots::atomic(&home.join("mobile-ca.sha256"),format!("{:x}\n",sha2::Sha256::digest(root)).as_bytes())?;
    Ok(tls)
}

fn acceptor(key: &[u8], der: &[u8]) -> io::Result<TlsAcceptor> {
    // ring is the cross-compiled provider for i686 and x86_64.
    #[allow(deprecated)]
    let cfg = ServerConfig::builder_with_provider(
        tokio_rustls::rustls::crypto::ring::default_provider().into(),
    )
    .with_safe_default_protocol_versions()
    .map_err(io::Error::other)?
    .with_no_client_auth()
    .with_single_cert(
        vec![CertificateDer::from(der.to_vec())],
        PrivatePkcs8KeyDer::from(key.to_vec()).into(),
    )
    .map_err(io::Error::other)?;
    Ok(TlsAcceptor::from(Arc::new(cfg)))
}

fn management_peer(ip: std::net::IpAddr) -> bool {
    ip == std::net::Ipv4Addr::new(10, 15, 0, 2)
}
pub async fn start(app: App) -> io::Result<()> {
    let home = PathBuf::from(
        std::env::var_os("VX_DATA_HOME").ok_or_else(|| io::Error::other("missing VM home"))?,
    );
    let tls = config(&home)?;
    let listener = tokio::net::TcpListener::bind("10.15.0.1:8788").await?;
    if vm_disk::appliance() {
        let ip=net_lab::portal_ip();
        let shared=tokio::net::TcpListener::bind(format!("{ip}:8443")).await?;
        #[cfg(feature="appliance")]
        let tls = mobile_config(&home, &ip)?;
        let routes=router(app.clone())
            .layer(axum::Extension(Management))
            .layer(axum::Extension(PortalAdmin(ip)));
        serve(shared,tls.clone(),routes,true);
    }
    serve(
        listener,
        tls,
        router(app).layer(axum::Extension(Management)),
        true,
    );
    Ok(())
}
fn reader_routes(app: App) -> Router {
    Router::new()
        .route("/api/v2/reader", post(business::reader))
        .route("/api/v2/reader/image/{id}", get(native_reader::download))
        .layer(DefaultBodyLimit::max(4096))
        .with_state(app)
}
#[tokio::test]
async fn xtensa_loopback() {
    let Some(root) = std::env::var_os("VX_XTENSA_TEST") else {
        return;
    };
    let home = PathBuf::from(root);
    let app = App::open(home.join(".verizonx-v2-lab")).unwrap();
    let tls = config(&home).unwrap();
    let station = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let admin = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addresses = format!(
        "{} {}",
        station.local_addr().unwrap().port(),
        admin.local_addr().unwrap().port()
    );
    serve(station, tls, reader_routes(app.clone()), false);
    fs::write(home.join("ports"), addresses).unwrap();
    axum::serve(admin, router(app)).await.unwrap();
}
fn serve(listener: tokio::net::TcpListener, tls: TlsAcceptor, routes: Router, admin: bool) {
    let shared = admin && listener.local_addr().is_ok_and(|a| a.port()==8443);
    let limit = Arc::new(Semaphore::new(16));
    tokio::spawn(async move {
        while let Ok((tcp, peer)) = listener.accept().await {
            if (shared && !net_lab::portal_peer(peer.ip())) || (admin && !shared && !management_peer(peer.ip())) {
                continue;
            }
            let Ok(guard) = limit.clone().try_acquire_owned() else {
                continue;
            };
            let service = hyper_util::service::TowerToHyperService::new(routes.clone().layer(axum::Extension(peer)));
            let tls = tls.clone();
            tokio::spawn(async move {
                let _guard = guard;
                if let Ok(Ok(stream)) =
                    tokio::time::timeout(Duration::from_secs(10), tls.accept(tcp)).await
                {
                    let mut builder = hyper::server::conn::http1::Builder::new();
                    builder.keep_alive(admin);
                    let conn =
                        builder.serve_connection(hyper_util::rt::TokioIo::new(stream), service);
                    if admin {
                        let _ = conn.await;
                    } else {
                        let _ = tokio::time::timeout(Duration::from_secs(35), conn).await;
                    }
                }
            });
        }
    });
}

#[cfg(feature="appliance")]
#[test]
fn mobile_ca_survives_reboot_and_is_unique_per_device() {
    let a = tempfile::tempdir().unwrap();
    let b = tempfile::tempdir().unwrap();
    mobile_config(a.path(), "10.0.0.1").unwrap();
    let path = a.path().join("mobile-ca.crt");
    let root = fs::read(&path).unwrap();
    mobile_config(a.path(), "10.0.0.1").unwrap();
    assert_eq!(fs::read(&path).unwrap(), root);
    mobile_config(b.path(), "10.0.0.1").unwrap();
    assert_ne!(fs::read(b.path().join("mobile-ca.crt")).unwrap(), root);
    assert!(mobile_config(b.path(), "../outside").is_err());
}

#[tokio::test]
async fn management_tls_reset_and_throttle() {
    use std::io::{Read, Write};
    use tokio_rustls::rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
    assert!(management_peer("10.15.0.2".parse().unwrap()));
    assert!(!management_peer("192.0.2.2".parse().unwrap()));
    let root = tempfile::tempdir().unwrap();
    let tls = config(root.path()).unwrap();
    let pem = fs::read(root.path().join("management.der")).unwrap();
    let start = 4 + u32::from_be_bytes(pem[..4].try_into().unwrap()) as usize;
    let mut trusted = RootCertStore::empty();
    trusted
        .add(CertificateDer::from(pem[start..].to_vec()))
        .unwrap();
    #[allow(deprecated)]
    let client = Arc::new(
        ClientConfig::builder_with_provider(
            tokio_rustls::rustls::crypto::ring::default_provider().into(),
        )
        .with_safe_default_protocol_versions()
        .unwrap()
        .with_root_certificates(trusted)
        .with_no_client_auth(),
    );
    let app = App::open(root.path().join("test")).unwrap();
    let key = random_id();
    {
        let store = app.store.lock().unwrap();
        store
            .db
            .execute("INSERT INTO owner VALUES(1,'fixture',?1)", [random_id()])
            .unwrap();
        store
            .db
            .execute(
                "INSERT INTO owner_recovery VALUES(1,?1)",
                [auth::digest(&key)],
            )
            .unwrap();
        store
            .db
            .execute("UPDATE login_limits SET failures=3", [])
            .unwrap();
    }
    let routes = router(app).layer(axum::Extension(Management));
    let sock = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = sock.local_addr().unwrap();
    let task = tokio::spawn(async move {
        while let Ok((socket, _)) = sock.accept().await {
            let stream = tls.accept(socket).await.unwrap();
            let service = hyper_util::service::TowerToHyperService::new(routes.clone());
            let _ = hyper::server::conn::http1::Builder::new()
                .serve_connection(hyper_util::rt::TokioIo::new(stream), service)
                .await;
        }
    });
    tokio::task::spawn_blocking(move||{
        let post=|path:&str,data:Value|{
            let conn=ClientConnection::new(client.clone(),"10.15.0.1".try_into().unwrap()).unwrap();
            let tcp=std::net::TcpStream::connect(addr).unwrap();
            tcp.set_read_timeout(Some(Duration::from_secs(25))).unwrap();
            let mut stream=StreamOwned::new(conn,tcp);
            let body=data.to_string();
            write!(stream,"POST /api/v2/{path} HTTP/1.1\r\nHost: 10.15.0.1:8788\r\nOrigin: https://10.15.0.1:8788\r\nX-VX2: local\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
            stream.flush().unwrap();
            let mut buffer=[0u8;4096];
            let mut reply=Vec::new();
            while !reply.windows(4).any(|b|b==b"\r\n\r\n"){
                let n=stream.read(&mut buffer).unwrap();
                assert!(n>0&&reply.len()<16384);
                reply.extend_from_slice(&buffer[..n]);
            }
            String::from_utf8(reply).unwrap()
        };
        let password=random_id();
        let reset=json!({"username":"fixture","key":key,"password":password});
        assert!(post("recover",reset.clone()).starts_with("HTTP/1.1 200"));
        let login=post("login",json!({"username":"fixture","password":password}));
        assert!(login.starts_with("HTTP/1.1 200")&&login.contains("; Secure"));
        for _ in 0..3{assert!(post("recover",reset.clone()).starts_with("HTTP/1.1 401"))}
        assert!(post("recover",reset).starts_with("HTTP/1.1 429"));
    }).await.unwrap();
    task.abort();
}
