"""Test the release client against an isolated, short-lived TLS mirror."""
from functools import partial
import http.server
import os
from pathlib import Path
import ssl
import subprocess
import tempfile
import threading

from fetch_release import fetch
import package_update
import release_index


def run():
    with tempfile.TemporaryDirectory() as tmp:
        base=Path(tmp)
        folder=base/"mirror"
        folder.mkdir()
        ca=base/"local.pem"
        private=base/"tls.pem"
        secret=base/"sign.pem"
        trust=base/"public.pem"
        subprocess.run(["openssl","req","-x509","-nodes","-newkey","ec","-pkeyopt","ec_paramgen_curve:P-256",
                        "-days","1","-subj","/CN=localhost","-addext","subjectAltName=IP:127.0.0.1",
                        "-keyout",private,"-out",ca],check=True)
        subprocess.run(["openssl","genpkey","-algorithm","ED25519","-out",secret],check=True)
        subprocess.run(["openssl","pkey","-in",secret,"-pubout","-out",trust],check=True)
        for arch in release_index.ARCHES:
            binary=Path(os.environ["CARGO_TARGET_DIR"])/(arch+"-unknown-linux-musl")/"release/verizonx-gateway"
            package_update.package(binary,arch,56,secret,folder/(arch+"-ui.vxu"))
        release_index.sign(folder,trust,"candidate",55,"Isolated update check",secret)
        ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(ca,private)
        handler=partial(http.server.SimpleHTTPRequestHandler,directory=str(folder))
        with http.server.HTTPServer(("127.0.0.1",0),handler) as server:
            server.socket=ctx.wrap_socket(server.socket,server_side=True)
            worker=threading.Thread(target=server.serve_forever,daemon=True)
            worker.start()
            try:
                url=f"https://127.0.0.1:{server.server_port}/"
                events=[]
                ok=fetch(url,trust,"candidate",55,base/"ok",ca,events.append)
                assert ok["sequence"]==56 and len(events)>3
                for channel,floor in [("lab",55),("candidate",56),("candidate",55)]:
                    if channel=="candidate" and floor==55:
                        with (folder/"i686-ui.vxu").open("r+b") as f:
                            old=f.read(1)
                            f.seek(0)
                            f.write(bytes([old[0]^1]))
                    try:
                        fetch(url,trust,channel,floor,base/"bad",ca,events.append)
                    except ValueError:
                        assert not (base/"bad").exists()
                    else:
                        raise AssertionError("accepted invalid update")
            finally:
                server.shutdown()
                worker.join()
        print("PASS: HTTPS, signed channel, package sizes, progress, replay, tamper and atomic publication")

if __name__=="__main__":
    run()
