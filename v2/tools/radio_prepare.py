"""Check all radio rootfs inputs against APT SHA-256 metadata before unpacking."""
import hashlib
from pathlib import Path
import re
import subprocess as sp
import sys

def prepare(base):
    packages = sorted(base.glob("*.deb"))
    expected = {"iw","hostapd","wpasupplicant","libnl-genl-3-200","libnl-route-3-200",
        "libnl-3-200","libpcsclite1","busybox-static","cpio",
        *("linux-"+part+"-6.8.0-155-generic" for part in ("image","modules","modules-extra"))}
    if {f.name.split("_")[0] for f in packages} != expected or len(packages)!=len(expected):
        raise ValueError("unexpected radio package set")
    for f in packages:
        meta=sp.check_output(["apt-cache","show",f.name.split("_")[0]],text=True)
        with f.open("rb") as src:
            digest=hashlib.file_digest(src,"sha256").hexdigest()
        if digest not in re.findall(r"^SHA256: (\w+)$",meta,re.M):
            raise ValueError("unverified "+f.name)
        print("Verified",f.name,digest)
    mods=base/"stage/mod"
    mods.mkdir(parents=True,exist_ok=True)
    for f in packages:
        if f.name.startswith("linux-modules"):
            with sp.Popen(["dpkg-deb","--fsys-tarfile",f],stdout=sp.PIPE) as p:
                sp.run(["tar","-xf","-","-C",mods,"--wildcards","--no-anchored","*.ko.zst"],stdin=p.stdout,check=True)
                if p.wait(): raise ValueError("module extraction")
        else:
            dest="guest" if f.name.startswith(("busybox-static_","cpio_","linux-image-")) else "root"
            sp.run(["dpkg-deb","-x",f,base/dest],check=True)

if __name__=="__main__":
    prepare(Path(sys.argv[1]))
