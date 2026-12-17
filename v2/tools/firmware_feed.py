"""One scheduled HTTPS update check for a stopped QEMU appliance."""
import argparse
import re
import fcntl
import hashlib
import http.client
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import time
from urllib.parse import urlsplit

from firmware_auto import event, permitted, window
from firmware_controller import probe
import firmware_vm as fw
import router_vm as vm


RELEASES = "https://github.com/evorajhonj/VerizonX/releases/"


def release_url(arch, mode):
    if arch not in ("i686", "x86_64") or mode not in ("bios", "uefi"):
        raise ValueError("unknown target")
    return RELEASES + f"latest/download/VerizonX-v2-{arch}-{mode}.vxf"


def redirect(location, asset):
    u = urlsplit(location)
    if u.scheme != "https" or u.fragment or "\\" in location or not location.isascii():
        raise ValueError("unsafe redirect")
    if u.netloc == "release-assets.githubusercontent.com" and u.path.startswith("/github-production-release-asset/"):
        return location
    if u.netloc == "github.com" and not u.query and re.fullmatch(
        r"/evorajhonj/VerizonX/releases/download/[a-zA-Z0-9][a-zA-Z0-9_.+-]*/" + re.escape(asset), u.path
    ):
        return location
    raise ValueError("unexpected release destination")


def download(url, ca, dest):
    lab = re.fullmatch(r"https://127\.0\.0\.1:[0-9]+/release\.vxf", url)
    if not lab and (ca is not None or url not in {
        release_url(a, m) for a in ("i686", "x86_64") for m in ("bios", "uefi")
    }):
        raise ValueError("expected VerizonX GitHub release")
    asset = url.rsplit("/", 1)[1]
    ctx = ssl.create_default_context(cafile=ca)
    for hop in range(4):
        u = urlsplit(url)
        conn = http.client.HTTPSConnection(u.hostname, u.port, timeout=20, context=ctx)
        try:
            conn.request("GET", u.path + ("?" + u.query if u.query else ""),
                         headers={"User-Agent": "VerizonX-v2"})
            response = conn.getresponse()
            if not lab and response.status in (301, 302, 303, 307, 308):
                url = redirect(response.getheader("Location", ""), asset)
                continue
            return receive(response, dest)
        finally:
            conn.close()
    raise ValueError("too many redirects")


def receive(response, dest):
    if response.status == 204:
        return None
    if response.status != 200 or response.getheader("Transfer-Encoding"):
        raise ValueError("unexpected package response")
    size = int(response.getheader("Content-Length", "0"))
    if not 0 < size <= fw.LIMIT:
        raise ValueError("invalid package size")
    digest = hashlib.sha256()
    deadline = time.monotonic() + 180
    with dest.open("xb") as out:
        while size:
            chunk = response.read(min(65536, size))
            if not chunk or time.monotonic() > deadline:
                raise ValueError("short or timed-out download")
            out.write(chunk)
            digest.update(chunk)
            size -= len(chunk)
    return digest.hexdigest()


def check(root, url, ca=None, bounds=None):
    with (root / "supervisor.lock").open("a") as lock, tempfile.TemporaryDirectory() as tmp:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        state = fw.status(root)
        active = state["active"]
        if state["trial"] or state["mode"] != ("uefi" if vm.uefi else "bios"):
            raise ValueError("recover pending trial or select matching boot mode")
        if vm.uefi and (state["arch"] == "i686") != (Path(os.environ["OVMF"]) / "OVMF32_CODE_4M.fd").is_file():
            raise ValueError("wrong UEFI architecture")
        if not permitted(bounds, time.time()):
            return "deferred"
        package = Path(tmp) / "download.vxf"
        digest = download(url if url is not None else release_url(state["arch"], state["mode"]), ca, package)
        if not digest or digest == state.get("last_feed"):
            return "unchanged"
        fw.verify(package, root / "trust.pem", state["arch"], state["mode"], state["floor"])
        if not permitted(bounds, time.time()):
            return "deferred"
        os.environ["VX_ROOT_MIB"] = str(state["capacity"])
        event(root, state, "feed-verified", digest)
        try:
            fw.install(root, package, lambda slot: probe(slot) and probe(slot, expand=False))
        except (RuntimeError, OSError, ValueError, subprocess.SubprocessError):
            current = fw.status(root)
            if current["active"] != active or current["trial"]:
                raise
            if not probe(root / active, expand=False):
                event(root, current, "fallback-unhealthy", digest)
                raise RuntimeError("previous slot did not recover")
            result = "retained"
        else:
            result = "promoted"
        current = fw.status(root)
        current["last_feed"] = digest
        event(root, current, result, digest)
        return result


def scheduled(root, url, ca, bounds, interval):
    """Optional bounded-frequency polling for a dedicated, stopped VM fixture."""
    if interval and interval < 300:
        raise ValueError("poll interval must be at least 300 seconds")
    while True:
        outcome = check(root, url, ca, bounds)
        print(outcome, flush=True)
        if outcome in ("promoted", "retained") or not interval:
            return outcome
        time.sleep(interval)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--window", type=window)
    parser.add_argument("--stopped", action="store_true", required=True)
    parser.add_argument("--poll", type=int, default=0, metavar="SECONDS",
                        help="poll a stopped lab fixture until promotion or failed readiness")
    args = parser.parse_args()
    outcome = scheduled(args.root.resolve(strict=True), None, None, args.window, args.poll)
    if outcome == "retained":
        raise SystemExit(1)
