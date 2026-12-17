"""Create or verify an offline signed lab app release. Never installs an update."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import verify_update

ARCHES = ("i686", "x86_64")
CHANNELS = ("lab", "candidate")
PRODUCT = "VerizonX-v2-offline-app-index-v1"


def package(folder, public, arch, floor):
    name = arch + "-ui.vxu"
    source = folder / name
    info = verify_update.inspect(source, public, arch, floor)
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return dict(file=name, bytes=source.stat().st_size, digest=digest, manifest=info)


def describe(folder, public, channel, floor, notes):
    if channel not in CHANNELS or not notes.strip() or len(notes.encode()) > 4096:
        raise ValueError("invalid release metadata")
    if any(not c.isprintable() and c!="\n" for c in notes):
        raise ValueError("invalid release notes")
    builds = {arch: package(folder, public, arch, floor) for arch in ARCHES}
    sequences = {item["manifest"]["sequence"] for item in builds.values()}
    if len(sequences)!=1:
        raise ValueError("mixed release sequences")
    return dict(product=PRODUCT, channel=channel, sequence=sequences.pop(),
                notes=notes, packages=builds)


def encode(doc):
    return json.dumps(doc, sort_keys=True, separators=(",",":"), ensure_ascii=False).encode()


def sign(folder, public, channel, floor, notes, key):
    data = encode(describe(folder, public, channel, floor, notes))
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)/"metadata"
        path.write_bytes(data)
        signature = subprocess.check_output(["openssl","pkeyutl","-sign","-inkey",key,"-rawin","-in",path],timeout=10)
        sig = Path(temp)/"signature"
        sig.write_bytes(signature)
        verify_signature(path, sig, public)
    with (folder/"release.vxi").open("xb") as out:
        out.write(signature+data)


def verify_signature(path, signature, public):
    result = subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey",public,
                             "-rawin","-in",path,"-sigfile",signature],timeout=10,capture_output=True)
    if result.returncode or signature.stat().st_size!=64:
        raise ValueError("untrusted release index")


def check(folder, public, channel, floor):
    index = folder/"release.vxi"
    if index.is_symlink() or not index.is_file():
        raise ValueError("regular release index required")
    with index.open("rb") as stream:
        raw = stream.read(16385)
    if not 64<len(raw)<=16384:
        raise ValueError("invalid index size")
    with tempfile.TemporaryDirectory() as temp:
        path, sig = Path(temp)/"metadata", Path(temp)/"signature"
        sig.write_bytes(raw[:64])
        path.write_bytes(raw[64:])
        verify_signature(path, sig, public)
    doc = json.loads(raw[64:])
    if not isinstance(doc,dict) or doc.get("channel")!=channel or not isinstance(doc.get("notes"),str):
        raise ValueError("wrong channel or invalid index")
    expected = describe(folder, public, channel, floor, doc["notes"])
    if encode(expected)!=raw[64:]:
        raise ValueError("release does not match its signed packages")
    return expected


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder",type=Path)
    parser.add_argument("trust",type=Path)
    parser.add_argument("channel",choices=CHANNELS)
    parser.add_argument("installed",type=int)
    parser.add_argument("--sign",type=Path)
    parser.add_argument("--notes",type=Path)
    args=parser.parse_args()
    if bool(args.sign)!=bool(args.notes):
        parser.error("provide both --sign and --notes to create a new index")
    if args.sign:
        sign(args.folder,args.trust,args.channel,args.installed,args.notes.read_text(encoding="utf8"),args.sign)
    print(json.dumps(check(args.folder,args.trust,args.channel,args.installed),indent=2))
