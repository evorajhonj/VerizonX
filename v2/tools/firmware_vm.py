"""Signed A/B full-image handoff for stopped, isolated QEMU fixtures.

Only regular files below a lab directory are used. No host mounts or device paths.
"""
import gzip
import io
import hashlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import fcntl

from ota import encode
from slots import commit
from provision_vm import provision as bios, MIB
from efi_vm import provision as efi

LIMIT = 64 * MIB


def regular(path):
    if not stat.S_ISREG(path.lstat().st_mode):
        raise ValueError("regular file required")
    return path


def inspect_boot(raw,arch,mode):
    # Restrict to the boot partition, before the squashfs payload.
    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as image:
        data=image.read(33280*512)
    if len(data)!=33280*512 or data[510:512]!=b"\x55\xaa":
        raise ValueError("invalid disk header")
    efi=data[512:520]==b"EFI PART"
    if efi!=(mode=="uefi") or data[450]!=(238 if efi else 131):
        raise ValueError("disk layout and signed boot mode differ")
    # Linux boot protocol setup header; XLF_KERNEL_64 is bit zero at 0x236.
    pos=data.find(b"HdrS",512)
    while pos!=-1:
        start=pos-0x202
        if start>=512 and start%512==0 and data[start+510:start+512]==b"\x55\xaa" and start+0x238<=len(data):
            if bool(data[start+0x236]&1)!=(arch=="x86_64"):
                raise ValueError("kernel and signed CPU differ")
            return
        pos=data.find(b"HdrS",pos+1)
    raise ValueError("missing Linux setup header")


def describe(raw, arch, mode, sequence):
    if (arch, mode) not in {("i686","bios"),("x86_64","bios"),("x86_64","uefi"),("i686","uefi")}:
        raise ValueError("unsupported firmware target")
    if type(sequence) is not int or not 17 < sequence < 2**63:
        raise ValueError("invalid firmware sequence")
    if len(raw)>LIMIT-2112 or not raw.startswith(b"\x1f\x8b"):
        raise ValueError("invalid firmware payload")
    inspect_boot(raw,arch,mode)
    return dict(product="VerizonX-v2",target="firmware-"+mode,arch=arch,schema=9,
                sequence=sequence,size=len(raw),sha256=hashlib.sha256(raw).hexdigest())


def pack(image,arch,mode,seq,key,out):
    raw=regular(image).read_bytes()
    manifest=encode(describe(raw,arch,mode,seq))
    with tempfile.TemporaryDirectory() as tmp:
        m=Path(tmp)/"manifest"
        m.write_bytes(manifest)
        sig=subprocess.check_output(["openssl","pkeyutl","-sign","-inkey",key,"-rawin","-in",m])
    if len(sig)!=64:
        raise ValueError("expected Ed25519")
    with out.open("xb") as f:
        f.write(sig+manifest+raw)


def verify(package,trust,arch,mode,floor):
    if regular(package).stat().st_size>LIMIT:
        raise ValueError("oversized package")
    data=package.read_bytes()
    stop=data.index(b"\n",64,2112)+1
    sig,manifest,raw=data[:64],data[64:stop],data[stop:]
    with tempfile.TemporaryDirectory() as tmp:
        m,s=Path(tmp)/"manifest",Path(tmp)/"sig"
        m.write_bytes(manifest)
        s.write_bytes(sig)
        v=subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey",regular(trust),
                       "-rawin","-in",m,"-sigfile",s],capture_output=True)
        if v.returncode:
            raise ValueError("untrusted firmware")
    parsed=json.loads(manifest)
    if not isinstance(parsed,dict) or type(parsed.get("sequence")) is not int:
        raise ValueError("invalid signed manifest")
    seq=parsed["sequence"]
    expected=describe(raw,arch,mode,seq)
    if seq<=19 and parsed.get("schema")==5:
        expected["schema"]=5
    if manifest!=encode(expected) or seq<=floor:
        raise ValueError("stale, damaged or wrong platform")
    return seq,raw


def make_slot(path,source,mode,capacity):
    path.mkdir(mode=0o700)
    disk=path/"router.img"
    (efi if mode=="uefi" else bios)(source,disk,128)
    if not 128<=capacity<=8192:
        raise ValueError("invalid capacity")
    with disk.open("r+b") as out:
        out.truncate(disk.stat().st_size+(capacity-128)*MIB)
        os.fsync(out.fileno())
    shutil.copyfile(disk,path/"base.img")


def initialize(root,source,arch,mode,trust,capacity=128):
    if arch not in ("x86_64","i686") or mode not in ("bios","uefi") or regular(source).stat().st_size>LIMIT:
        raise ValueError("unsupported appliance")
    inspect_boot(source.read_bytes(),arch,mode)
    root.mkdir(mode=0o700)
    commit(root,"trust.pem",regular(trust).read_bytes())
    make_slot(root/"A",source,mode,capacity)
    data=root/"A"/"data.img"
    with data.open("xb") as f:
        f.truncate(192*MIB)
    subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-L","VX17-STATE",data],check=True)
    commit(root,"state",encode(dict(active="A",trial=None,floor=17,arch=arch,mode=mode,capacity=capacity)))


def status(root):
    return json.loads(regular(root/"state").read_bytes())


def extract(root,output):
    # Read the upload from the stopped VM's state disk, never via a host mount.
    data=regular(root/status(root)["active"]/"data.img")
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(["debugfs","-R","dump /pending.vxf package",data.resolve()],cwd=td,check=True)
        with output.open("xb") as dst, regular(Path(td)/"package").open("rb") as src:
            shutil.copyfileobj(src,dst)


def install(root,package,health):
    with (root/"lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        state=status(root)
        active=state["active"]
        seq,raw=verify(package,root/"trust.pem",state["arch"],state["mode"],state["floor"])
        name=("B" if active.startswith("A") else "A")+"-"+str(seq)
        target=root/name
        # Reserve the sequence first. A crash while creating files must not
        # leave the next supervisor trying to reuse a partially built slot.
        state.update(trial=name,floor=seq)
        commit(root,"state",encode(state))
        with tempfile.TemporaryDirectory() as td:
            image=Path(td)/"candidate.img.gz"
            image.write_bytes(raw)
            make_slot(target,image,state["mode"],state["capacity"])
        with regular(root/active/"data.img").open("rb") as source,(target/"data.img").open("xb") as dest:
            shutil.copyfileobj(source,dest)
            dest.flush()
            os.fsync(dest.fileno())
        # The previous disk pair remains selected during trial, including on power loss.
        try:
            if not health(target):
                raise RuntimeError("firmware readiness failed")
            for part in ("router.img","data.img"):
                with regular(target/part).open("rb") as f:
                    os.fsync(f.fileno())
            directory=os.open(target,os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
            state.update(active=name,previous=active)
        finally:
            state["trial"]=None
            commit(root,"state",encode(state))
        return name


if __name__=="__main__":
    import sys
    _,source,arch,mode,seq,key,dest=sys.argv
    pack(Path(source),arch,mode,int(seq),Path(key),Path(dest))
