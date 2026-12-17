use super::*;

fn entry(line: &str) -> Option<Value> {
    let mut words = line.split_whitespace();
    let _weekday = words.next()?;
    let mon = words.next()?;
    let month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec"
        .split_whitespace()
        .position(|s| s == mon)?
        + 1;
    let day = words.next()?.parse::<u8>().ok()?;
    let clock = words.next()?;
    let year = words.next()?.parse::<u16>().ok()?;
    if !(1..=31).contains(&day) || clock.len() != 8 {
        return None;
    }
    let (_, level) = words.next()?.split_once('.')?;
    let raw = words.next()?;
    let tag = raw.split(['[', ':']).next()?;
    if !matches!(
        tag,
        "kernel" | "dnsmasq" | "dnsmasq-dhcp" | "netifd" | "procd" | "vx-suite" | "vx-status"
    ) {
        return None;
    }
    let severity = match level {
        "emerg" | "alert" | "crit" | "err" => "Error",
        "warn" | "warning" => "Warning",
        "debug" => "Debug",
        _ => "Info",
    };
    let mut message = words.collect::<Vec<_>>().join(" ");
    let lower = message.to_ascii_lowercase();
    if [
        "password",
        "secret",
        "bearer",
        "cookie",
        "token",
        "credential",
        "private key",
        "enrollment",
        "authorization",
    ]
    .iter()
    .any(|k| lower.contains(k))
    {
        message = "[sensitive event omitted]".into();
    }
    Some(
        json!({"date":format!("{year:04}-{month:02}-{day:02}"),"clock":clock,"tag":tag,"level":severity,"message":message}),
    )
}

fn snapshot(path: &std::path::Path) -> Option<Value> {
    use std::io::Read;
    let meta = path.symlink_metadata().ok()?;
    if !meta.is_file()
        || meta.len() > 131072
        || meta.modified().ok()?.elapsed().ok()?.as_secs() > 35
    {
        return None;
    }
    let mut buf = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(131073)
        .read_to_end(&mut buf)
        .ok()?;
    if buf.len() > 131072 {
        return None;
    }
    let rows = String::from_utf8_lossy(&buf)
        .lines()
        .rev()
        .take(256)
        .filter_map(entry)
        .collect::<Vec<_>>();
    Some(json!({"available":true,"rows":rows}))
}
pub async fn read(State(a): State<App>, h: HeaderMap) -> Result<Json<Value>> {
    let id = auth::identity(&h, ADMIN_COOKIE)?;
    a.run(move |s, n| {
        auth::authorized(&s.db, &id, n)?;
        #[cfg(all(feature="appliance",target_os="linux"))]
        if vm_disk::appliance(){
            return Ok(Json(snapshot(std::path::Path::new("/tmp/vx-hardware/current"))
                .unwrap_or_else(||json!({"available":false,"rows":[]}))));
        }
        let enabled = s.network.lab && std::path::Path::new("/etc/vx-guest").is_file();
        Ok(Json(
            if enabled {
                snapshot(std::path::Path::new("/tmp/vx-log-snapshot/current"))
            } else {
                None
            }
            .unwrap_or_else(|| json!({"available":false,"rows":[]})),
        ))
    })
    .await
}

#[test]
fn logs_bound_filter_and_redact() {
    let event=entry("Thu Dec 17 21:12:00 2026 daemon.warn vx-status: LAN: not detected").unwrap();
    assert_eq!(event["level"],"Warning");
    assert_eq!(event["message"],"LAN: not detected");
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("current");
    let line = "Wed Dec 16 11:02:05 2026 daemon.warn dnsmasq[12]: timeout\n";
    fs::write(&path, line.repeat(300)).unwrap();
    let rows = snapshot(&path).unwrap();
    assert_eq!(rows["rows"].as_array().unwrap().len(), 256);
    assert_eq!(rows["rows"][0]["level"], "Warning");
    assert_eq!(rows["rows"][0]["date"], "2026-12-16");
    assert!(entry(&line.replace("dnsmasq", "other")).is_none());
    assert!(
        !entry(&line.replace("timeout", "password=bad"))
            .unwrap()
            .to_string()
            .contains("bad")
    );
}
#[cfg(all(test, feature = "vm-router", target_os = "linux"))]
#[test]
fn guest_reads_bounded_log_bridge() {
    if std::env::var("VX_ISOLATED_SUITE").as_deref() != Ok("1") {
        return;
    }
    assert!(crate::vm_disk::fixture() && !std::path::Path::new("/sys/class/net/eth0").exists());
    use std::process::Command;
    assert!(
        Command::new("logger")
            .args(["-t", "vx-suite", "fixture-snapshot-check"])
            .status()
            .unwrap()
            .success()
    );
    let src = include_str!("../../../tools/vm-log-snapshot")
        .replace("/tmp/vx-log-snapshot", "/tmp/vx-test-logs");
    fs::write("/tmp/vx-test-log.sh", src).unwrap();
    let output = Command::new("/bin/sh")
        .args(["/tmp/vx-test-log.sh", "--once"])
        .output()
        .unwrap();
    assert!(output.status.success(), "{:?}", output);
    assert!(
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(entry)
            .any(|v| v["message"] == "fixture-snapshot-check"),
        "{:?}",
        output
    );
}
