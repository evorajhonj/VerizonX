#!/usr/bin/env python3
"""Offline app update preflight only. Never downloads, installs or runs a payload."""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile


def describe(path, arch, sequence):
    payload = path.read_bytes()
    if len(payload) < 64 or payload[:4] != b"\x7fELF" or payload[5] != 1:
        raise ValueError("expected Linux ELF")
    if (payload[4], struct.unpack_from("<H",payload,18)[0]) != {"i686":(1,3),"x86_64":(2,62)}[arch]:
        raise ValueError("architecture mismatch")
    if type(sequence) is not int or sequence < 1:
        raise ValueError("invalid sequence")
    return {"product":"VerizonX-v2","target":"app","schema":9,"arch":arch,
            "sequence":sequence,"size":len(payload),"sha256":hashlib.sha256(payload).hexdigest()}


def encode(data):
    return (json.dumps(data, sort_keys=True,separators=(",",":"))+"\n").encode()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode",choices=["manifest","verify"])
    p.add_argument("app",type=Path)
    p.add_argument("arch",choices=["i686","x86_64"])
    p.add_argument("sequence",type=int,help="new sequence for manifest; installed sequence for verify")
    p.add_argument("--manifest",type=Path)
    p.add_argument("--signature",type=Path)
    p.add_argument("--trusted-key",type=Path)
    a=p.parse_args()
    if a.mode=="manifest":
        print(encode(describe(a.app,a.arch,a.sequence)).decode(),end="")
        return
    if not all((a.manifest,a.signature,a.trusted_key)) or a.sequence<0:
        p.error("verification requires manifest, signature, trusted key and nonnegative installed sequence")
    raw=a.manifest.read_bytes()
    if len(raw)>2048:
        p.error("manifest too large")
    with tempfile.TemporaryDirectory() as root:
        saved=Path(root)/"manifest"
        saved.write_bytes(raw)
        subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey",a.trusted_key,
                        "-rawin","-in",saved,"-sigfile",a.signature],check=True)
    seq=json.loads(raw)["sequence"]
    if raw!=encode(describe(a.app,a.arch,seq)) or seq<=a.sequence:
        p.error("wrong target, stale sequence or modified payload")
    print("PASS: application preflight only; no changes applied")


if __name__=="__main__":
    main()
