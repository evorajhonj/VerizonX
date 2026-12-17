"""Sign a native ESP32 app (not a combined flash image) using an offline Ed25519 key."""
import hashlib
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile

def package(app, key):
    markers = re.findall(rb"VerizonX-ESP32:([0-9]+)\x00", app)
    if (b"TLS_OPEN" in app or b"VX_POST " in app or b"VX_READ " in app or len(markers) != 1 or not 1024 <= len(app) <= 1966080
            or app[0] != 0xe9 or app[12:14] != bytes(2)):
        raise ValueError("expected a single versioned classic ESP32 application")
    version = int(markers[0])
    if not 1 <= version <= 2147483647:
        raise ValueError("invalid sequence")
    header = struct.pack("<4sII32s", b"VX60", version, len(app), hashlib.sha256(app).digest())
    with tempfile.TemporaryDirectory() as tmp:
        data, sig, pub = (Path(tmp)/s for s in ("header", "sig", "pub"))
        data.write_bytes(header)
        subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
        args = ["openssl","pkeyutl","-rawin","-in",data]
        subprocess.run(args+["-sign","-inkey",key,"-out",sig],check=True)
        subprocess.run(args+["-verify","-pubin","-inkey",pub,"-sigfile",sig],check=True)
        if len(sig.read_bytes()) != 64:
            raise ValueError("expected Ed25519 signature")
        return version, header + sig.read_bytes() + app

if __name__ == "__main__":
    app, key, dest = map(Path, sys.argv[1:])
    version, blob = package(app.read_bytes(), key)
    with dest.open("xb") as out:
        out.write(blob)
    print(f"{version}:{hashlib.sha256(blob).hexdigest()}")
