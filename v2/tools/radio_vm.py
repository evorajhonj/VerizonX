"""Boot two mac80211_hwsim radios inside a diskless QEMU guest; no NIC or host module loading."""
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess as sp
import sys
import tempfile

from fabric_lab import radio

INIT="""#!/bin/busybox sh
export PATH=/bin
/bin/busybox --install -s /bin
mount -t proc none /proc
mount -t sysfs none /sys
mount -t devtmpfs none /dev
mkdir -p /run /var/run /tmp /etc
fail(){ echo VX_RADIO_ERROR; cat /tmp/ap /tmp/client; poweroff -f; }
for m in cfg80211 libarc4 mac80211 cmac ccm; do insmod /$m.ko || fail; done
insmod /mac80211_hwsim.ko radios=2 || fail
ip link set lo up
hostapd /hostapd.conf >/tmp/ap 2>&1 &
sleep 2
unshare -n sleep 85 &
peer=$!
sleep 1
iw phy phy1 set netns "$peer" || fail
nsenter -t "$peer" -n ip link set lo up || fail
nsenter -t "$peer" -n wpa_supplicant -i wlan1 -D nl80211 -c /wpa_supplicant.conf >/tmp/client 2>&1 &
for i in $(seq 1 30); do
 if grep -q CTRL-EVENT-CONNECTED /tmp/client;then
  ip addr add 10.91.0.1/24 dev wlan0
  nsenter -t "$peer" -n ip addr add 10.91.0.2/24 dev wlan1 || fail
  mkdir -p /tmp/reader
  echo '{"board":"ESP32","interface":"wifi","firmware":"2","uptime":7}' >/tmp/reader/heartbeat
  nsenter -t "$peer" -n httpd -h /tmp/reader -p 10.91.0.2:8181 || fail
  wget -q -T 6 -O /tmp/received http://10.91.0.2:8181/heartbeat || fail
  cmp /tmp/reader/heartbeat /tmp/received || fail
  echo VX_RADIO_HEARTBEAT
  grep -q AP-STA-CONNECTED /tmp/ap && { echo VX_RADIO_ASSOCIATED; poweroff -f; }
 fi
 sleep 1
done
fail
"""


def run(base,plan,appliance=None):
    base=base.resolve()
    libs=str(base/"root/usr/lib/x86_64-linux-gnu")
    with tempfile.TemporaryDirectory(dir=base,prefix="radio-") as tmp:
        tmp=Path(tmp)
        root=tmp/"root"
        for d in ["bin","dev","sys","proc"]:
            (root/d).mkdir(parents=True,exist_ok=True)
        shutil.copy(base/"guest/usr/bin/busybox",root/"bin")
        for cmd in ("hostapd","wpa_supplicant","iw"):
            binary=next(f for f in (base/"root").rglob(cmd) if f.is_file() and f.parent.name in ("sbin","bin"))
            shutil.copy(binary,root/"bin")
            links=sp.check_output(["ldd",binary],env=dict(os.environ,LD_LIBRARY_PATH=libs),text=True)
            for path in re.findall(r"(/[^ ]+) \(0x",links):
                dst=root/("lib/x86_64-linux-gnu/"+Path(path).name if path.startswith(libs+"/") else path.lstrip("/"))
                dst.parent.mkdir(parents=True,exist_ok=True)
                shutil.copy(path,dst)
        for name in ["cfg80211","libarc4","mac80211","cmac","ccm","mac80211_hwsim"]:
            path,=(base/"stage/mod").rglob(name+".ko.zst")
            with (root/(name+".ko")).open("wb") as out:
                sp.run(["zstd","-dc",path],stdout=out,check=True)
        if appliance:
            gateway,output_dir=appliance
            output_dir.mkdir(exist_ok=True)
            (root/"etc").mkdir(exist_ok=True)
            shutil.copy(Path(__file__).with_name("vm-fabric"),root/"etc/vx-fabric")
            shutil.copy(gateway,root/"bin/verizonx-gateway")
            shutil.copy(Path(__file__).with_name("vm-radio-init"),root/"init")
        else:
            (root/"init").write_text(INIT)
        (root/"init").chmod(0o755)
        for mode in ["wpa2","wpa3"]:
            secret=secrets.token_hex(16)
            for wireless in [False,True]:
                for name,body in radio(dict(plan,encryption=mode,wireless_uplink=wireless),secret).items():
                    (root/name).write_text(body)
            if appliance:
                settings=root/"etc/verizonx/.verizonx-v2-lab"
                settings.mkdir(parents=True,exist_ok=True)
                profile=dict(plan,encryption=mode,version=1,bridge=True,secondary=True,gaming=True,browsing=False,
                    tether=False,ads=False,modem_nat=True,targets=["198.51.100.2","203.0.113.2"],wireless_uplink=True)
                (settings/"fabric.json").write_text(json.dumps(profile))
                for role,ssid,interface in [("lan",plan["ssid"],"wlan0"),("wan","VX-ISP","wlan3")]:
                    key=secrets.token_hex(16)
                    secret_path=root/("etc/vx-ap.key" if role=="lan" else "etc/vx-wan.key")
                    secret_path.write_text(key)
                    secret_path.chmod(0o600)
                    for wireless in [False,True]:
                        if (role=="lan")!=wireless:continue
                        config=radio(dict(plan,ssid=ssid,encryption=mode,wireless_uplink=wireless),key)
                        body=next(iter(config.values())).replace("interface=wlan0","interface="+interface)
                        (root/(role+("-sta" if wireless else "-ap"))).write_text(body)
                for old in ("hostapd.conf","wpa_supplicant.conf"):
                    (root/old).unlink(missing_ok=True)
            initrd=tmp/"initrd"
            files=b"".join(os.fsencode(f.relative_to(root))+b"\0" for f in sorted(root.rglob("*")))
            with initrd.open("wb") as out:
                sp.run([base/"guest/usr/bin/cpio","--owner=0:0","-0","-o","-H","newc"],cwd=root,input=files,stdout=out,check=True)
            kernel,=(base/"guest/boot").glob("vmlinuz-*")
            with (tmp/"guest.log").open("wb") as console:
                proc=sp.run([os.environ["QEMU"],"-bios",Path(os.environ["SEABIOS"])/"bios-256k.bin","-L",Path(os.environ["SEABIOS"]).parent/"qemu","-machine","pc,accel=tcg","-cpu","max",
                 "-m","512","-vga","none","-display","none","-monitor","none","-serial","stdio","-nic","none","-no-reboot",
                 "-kernel",kernel,"-initrd",initrd,"-append","console=ttyS0 quiet panic=1 nokaslr"+(" vx_hwsim=1" if appliance else "")],
                 stdout=console,stderr=sp.STDOUT,timeout=130)
            log=(tmp/"guest.log").read_bytes().decode(errors="replace").replace(secret,"[redacted]")
            if appliance:
                if "VX_RADIO_ERROR" in log or not all("VX_RADIO_"+m in log for m in ("ASSOCIATED","PORTAL","WAN","LOSS")):
                    raise RuntimeError(log[-2400:])
                shutil.copy(kernel,output_dir/"vmlinuz")
                shutil.copy(initrd,output_dir/(mode+".initrd"))
                print("PASS",mode,"simultaneous AP, customer portal, admin isolation, station WAN and loss")
                continue
            if "VX_RADIO_HEARTBEAT" not in log or "VX_RADIO_ASSOCIATED" not in log or "VX_RADIO_ERROR" in log:
                raise RuntimeError(log[-1600:])
            print("PASS",mode,"AP station association and isolated heartbeat transfer",plan["country"],plan["channel"],"hidden",plan["hidden"])


if __name__=="__main__":
    if sys.argv[2]=="--appliance":
        run(Path(sys.argv[1]),dict(ssid="VerizonX",radio=True,country="PH",channel=6,hidden=True),
            (Path(sys.argv[3]),Path(sys.argv[4])))
    else:
        run(Path(sys.argv[1]),json.loads(Path(sys.argv[2]).read_text()))
