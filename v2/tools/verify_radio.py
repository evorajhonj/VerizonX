"""Gate radio support using final image contents, not package names in the build plan."""
import sys
import tarfile
from pathlib import PurePosixPath

def verify(archive):
    with tarfile.open(archive,"r:gz") as tar:
        files={str(PurePosixPath(e.name)):e for e in tar}
        for name in ("hostapd","wpa_supplicant"):
            entry=files["usr/sbin/"+name]
            if not entry.issym() or entry.linkname not in ("wpad","/usr/sbin/wpad"):
                raise ValueError("invalid radio daemon "+name)
        for path in ("usr/sbin/wpad","usr/sbin/iw","usr/bin/verizonx-gateway","etc/init.d/verizonx"):
            entry=files[path]
            if not entry.isfile() or not entry.mode&0o111 or entry.size==0:
                raise ValueError("not executable: "+path)
        for name in ("cfg80211","mac80211","mac80211_hwsim"):
            if not any(p.startswith("lib/modules/") and p.endswith("/"+name+".ko") and e.size
                       for p,e in files.items()):
                raise ValueError("missing module: "+name)
        if tar.extractfile(files["etc/modules.d/99-vx-hwsim"]).read().strip()!=b"mac80211_hwsim radios=4":
            raise ValueError("incorrect radio count")
        if any(p in files for p in ("etc/vx-ap.key","etc/vx-wan.key")):
            raise ValueError("credentials must be generated in each VM")
        if b"vx_radio_services" not in tar.extractfile(files["etc/vx-fabric"]).read():
            raise ValueError("no radio supervisor")
    print("PASS radio modules, AP and station daemons, guest startup and no embedded radio keys")

if __name__=="__main__":
    verify(sys.argv[1])
