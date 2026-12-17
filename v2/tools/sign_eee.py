"""Offline packaging for the signed Eee appliance. Never uploads or embeds a secret."""
import argparse
from pathlib import Path
import subprocess
import tempfile
from package_update import package
from verify_update import inspect

def build(root, key, sequence, floor):
    app = root / "build/i686-unknown-linux-musl/release/verizonx-gateway"
    if not 61 <= floor < sequence < 2**64:
        raise ValueError("choose a sequence above every prior trial (base 61)")
    if not key.is_file() or key.is_symlink() or key.stat().st_mode & 0o077:
        raise ValueError("private key must be an owner-only regular file")
    if app.stat().st_size > 32*1024*1024-2112 or b"ota-preflight" not in app.read_bytes():
        raise ValueError("expected a compatible appliance binary")
    with tempfile.TemporaryDirectory() as tmp:
        pub = Path(tmp) / "public.pem"
        subprocess.run(["openssl","pkey","-in",key,"-pubout","-out",pub],check=True)
        raw = subprocess.check_output(["openssl","pkey","-pubin","-in",pub,"-outform","DER"])
        if raw != bytes.fromhex("302a300506032b6570032100")+(root/"ota.pub").read_bytes():
            raise ValueError("wrong appliance signing key")
        test = Path(tmp)/"signed.vxu"
        package(app,"i686",sequence,key,test)
        inspect(test,pub,"i686",floor)
        out = root/"releases"/str(sequence)/"VerizonX-v2-eee-i686.vxu"
        out.parent.mkdir(parents=True,exist_ok=True)
        with out.open("xb") as stream:
            stream.write(test.read_bytes())
        return out

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("sequence",type=int)
    p.add_argument("--floor",required=True,type=int)
    p.add_argument("--key",type=Path,default=Path.home()/".local/share/verizonx-signing/eee-ota-ed25519.pem")
    args=p.parse_args()
    print(build(Path("artifacts/eee"),args.key,args.sequence,args.floor))
