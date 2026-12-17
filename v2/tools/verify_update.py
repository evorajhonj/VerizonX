"""Verify offline .vxu files against an independently supplied lab trust key."""
from pathlib import Path
import argparse
import json
import subprocess
import tempfile
import ota


def inspect(package,key,arch,floor):
    if package.is_symlink() or not package.is_file() or package.stat().st_size>64*1024*1024:
        raise ValueError("expected regular package up to 64 MiB")
    with package.open("rb") as src:
        signature=src.read(64)
        header=src.readline(2049)
        if len(signature)!=64 or len(header)>2048 or not header.endswith(b"\n"):
            raise ValueError("truncated or oversized manifest")
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            (root/"header").write_bytes(header)
            (root/"signature").write_bytes(signature)
            check=subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey",str(key.resolve(strict=True)),
                "-rawin","-in","header","-sigfile","signature"],cwd=root,timeout=10,capture_output=True)
            if check.returncode:
                raise ValueError("signature mismatch")
            m=json.loads(header)
            if not isinstance(m,dict) or type(m.get("sequence")) is not int or not 0<=floor<m["sequence"]<2**64:
                raise ValueError("stale or invalid sequence")
            payload=root/"payload"
            with payload.open("wb") as dst:
                for chunk in iter(lambda:src.read(1024*256),b""):
                    if dst.tell()+len(chunk)>64*1024*1024:
                        raise ValueError("oversized payload")
                    dst.write(chunk)
            if header!=ota.encode(ota.describe(payload,arch,m["sequence"])):
                raise ValueError("incompatible or modified payload")
            return m


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package",type=Path)
    parser.add_argument("key",type=Path)
    parser.add_argument("arch",choices=("i686","x86_64"))
    parser.add_argument("installed",type=int)
    args=parser.parse_args()
    print(json.dumps(inspect(args.package,args.key,args.arch,args.installed),indent=2))
