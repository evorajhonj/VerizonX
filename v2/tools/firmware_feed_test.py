"""Loopback HTTPS feed -> QEMU candidate -> fallback -> next signed release."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import shutil
import ssl
import subprocess as sp
import sys
import tempfile
from threading import Thread
from unittest.mock import patch

import firmware_feed as feed
import firmware_vm as fw
from migrate_vm import LAB, seed, inspect
from migrate_payload import extract


def run(work, old, new):
    arch, mode = "x86_64", "bios"
    home = work / "seed"
    home.mkdir()
    extract(old, work / "old")
    expected = seed(work / "old", home)
    key, pub, tls, cert, bundle = [work / x for x in ("key", "pub", "tls", "cert", "release")]
    sp.run(["openssl","genpkey","-algorithm","ED25519","-out",key],check=True)
    sp.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
    sp.run(["openssl","req","-x509","-newkey","ec","-pkeyopt","ec_paramgen_curve:P-256",
            "-nodes","-days","1","-keyout",tls,"-out",cert,"-subj","/CN=localhost",
            "-addext","subjectAltName=IP:127.0.0.1"],check=True)
    root = work / "machine"
    fw.initialize(root, old, arch, mode, pub)
    disk = root / "A/data.img"
    sp.run(["mke2fs","-q","-F","-t","ext4","-O","^orphan_file","-L","VX17-STATE","-d",home,disk],check=True)
    fixes = "".join(f"set_inode_field /{p.relative_to(home)} {field} 65534\n"
                    for p in [home/LAB, *(home/LAB).rglob("*")] for field in ("uid","gid"))
    sp.run(["debugfs","-w","-f","-",disk],input=fixes,text=True,stdout=sp.DEVNULL,check=True)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Length",str(bundle.stat().st_size))
            self.end_headers()
            with bundle.open("rb") as src:
                shutil.copyfileobj(src,self.wfile)

    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert,tls)
    with HTTPServer(("127.0.0.1",0),Handler) as server:
        server.socket = ctx.wrap_socket(server.socket,server_side=True)
        Thread(target=server.serve_forever,daemon=True).start()
        url = f"https://127.0.0.1:{server.server_port}/release.vxf"
        fw.pack(new,arch,mode,61,key,bundle)
        try:
            feed.check(root,url)
        except ssl.SSLCertVerificationError:
            print("PASS untrusted TLS rejected")
        else:
            raise AssertionError("untrusted TLS accepted")
        with bundle.open("r+b") as f:
            b = f.read(1)
            f.seek(0)
            f.write(bytes([b[0]^1]))
        try:
            feed.check(root,url,cert)
        except ValueError as exc:
            assert "untrusted firmware" in str(exc)
            print("PASS invalid signature rejected")
        else:
            raise AssertionError("invalid signature accepted")
        bundle.unlink()
        fw.pack(new,arch,mode,61,key,bundle)
        real = feed.probe
        boots = []
        def reject_second(slot, **kw):
            if slot.name=="B-61" and not kw:
                ok = real(slot)
                assert ok
                boots.append("candidate")
                return True
            if slot.name=="B-61":
                boots.append("forced-failure")
                return False
            boots.append("fallback")
            return real(slot,**kw)
        with patch.object(feed,"probe",reject_second):
            assert feed.check(root,url,cert)=="retained"
        assert boots==["candidate","forced-failure","fallback"]
        assert fw.status(root)["active"]=="A" and not fw.status(root)["trial"]
        inspect(root/"A",work,False,expected)
        inspect(root/"B-61",work,True,expected)
        print("PASS candidate migrated, simulated second-check failure, old slot booted with original records")
        assert feed.check(root,url,cert)=="unchanged"
        bundle.unlink()
        fw.pack(new,arch,mode,62,key,bundle)
        assert feed.scheduled(root,url,cert,None,300)=="promoted"
        assert fw.status(root)["active"]=="B-62"
        inspect(root/"B-62",work,True,expected)
        assert feed.check(root,url,cert)=="unchanged"
        print("PASS HTTPS retry, two healthy boots, records preserved, duplicate skipped")
        server.shutdown()


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("assertions required")
    with tempfile.TemporaryDirectory(prefix="vx-feed-") as tmp:
        run(Path(tmp),Path(sys.argv[1]),Path(sys.argv[2]))
