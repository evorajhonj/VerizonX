"""Package a signed VM gateway app. The signing key never enters the image."""
import subprocess
import sys
import tempfile
from pathlib import Path
import ota

def package(app,arch,seq,key,out):
    raw=ota.encode(ota.describe(app,arch,seq))
    with tempfile.TemporaryDirectory() as d:
        manifest=Path(d)/"manifest"
        manifest.write_bytes(raw)
        sig=subprocess.check_output(["openssl","pkeyutl","-sign","-inkey",key,"-rawin","-in",manifest])
    if len(sig)!=64:
        raise ValueError("expected Ed25519")
    with out.open("xb") as output:
        output.write(sig+raw+app.read_bytes())

if __name__=="__main__":
    _,app,arch,seq,key,destination=sys.argv
    package(Path(app),arch,int(seq),Path(key),Path(destination))
