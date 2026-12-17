"""Acquire only the disposable guest files for radio_vm.py; no packages are installed."""
import argparse
import os
from pathlib import Path
import re
import subprocess as sp
import tempfile


def prepare(base,kernel):
    if os.getuid()==0 or not re.fullmatch(r"\d+\.\d+\.\d+-\d+-generic",kernel):
        raise ValueError("unprivileged VM user and generic kernel version required")
    packages=["iw","hostapd","wpasupplicant","libnl-genl-3-200","libnl-route-3-200","libnl-3-200","libpcsclite1",
              "cpio","busybox-static",*["linux-"+name+"-"+kernel for name in ("image","modules","modules-extra")]]
    sp.run(["apt-get","-o","Acquire::Retries=1","download",*packages],cwd=base,check=True,timeout=240)
    mods=base/"stage/mod"
    mods.mkdir(parents=True)
    for pkg in base.glob("*.deb"):
        name=pkg.name.split("_")[0]
        if name.startswith("linux-modules"):
            with sp.Popen(["dpkg-deb","--fsys-tarfile",pkg],stdout=sp.PIPE) as process:
                sp.run(["tar","-xf","-","-C",mods,"--wildcards","--no-anchored","*.ko.zst"],
                       stdin=process.stdout,check=True)
                if process.wait()!=0:
                    raise ValueError("module extraction failed")
        else:
            dst="guest" if name in ("cpio","busybox-static","linux-image-"+kernel) else "root"
            sp.run(["dpkg-deb","-x",pkg,base/dst],check=True)


if __name__=="__main__":
    from radio_vm import run
    import json
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("profile",type=Path)
    p.add_argument("--kernel",default="6.8.0-155-generic")
    args=p.parse_args()
    with tempfile.TemporaryDirectory(prefix="vx-radio-") as folder:
        base=Path(folder)
        prepare(base,args.kernel)
        run(base,json.loads(args.profile.read_text()))
