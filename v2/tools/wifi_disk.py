"""Test both onboard directions on one standard VM disk, without injecting any daemons."""
from pathlib import Path
import gzip
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import router_vm as vm


def run(image,root,mode,peer=None):
    assert mode in ('wpa2','wpa3')
    vm.provision(image,root/"router.img",128)
    seed=root/"seed"
    seed.mkdir()
    if peer:
        shutil.copy(peer,seed/"peer")
        (seed/"peer").chmod(0o755)
        shutil.copyfile(Path(__file__).with_name("wifi-forward"),seed/"forward")
    import json
    home=seed/".verizonx-v2-lab"
    home.mkdir()
    (home/"fabric.json").write_text(json.dumps(dict(version=1,bridge=True,secondary=True,
        gaming=True,browsing=True,tether=True,ads=True,modem_nat=True,
        targets=["198.51.100.2","203.0.113.2"],radio=True,ssid="VM",hidden=False,
        country="PH",channel=6,encryption=mode,wireless_uplink=True)))
    state=root/"data.img"
    with state.open("xb") as f:
        f.truncate(64*1024*1024)
    subprocess.run(["mke2fs","-q","-t","ext4","-O","^orphan_file","-d",seed,state],check=True)
    def output(role="router"):
        return (root/(role+".log")).read_text(errors="replace")
    def wait(marker,seconds=210,role="router",offset=0):
        deadline=time.monotonic()+seconds
        while marker not in output(role)[offset:]:
            if "\nVX_FORWARD_FAILED" in output(role):
                raise RuntimeError("forwarding fixture failed: "+output(role)[-900:])
            if time.monotonic()>deadline or p.poll() is not None:
                raise RuntimeError(marker+" missing: "+output(role)[-850:])
            time.sleep(1)
    def send(line):
        p.stdin.write((line+"\n").encode())
        p.stdin.flush()
    def console():
        send("")
        time.sleep(2)
    lan="02:56:58:00:00:01"
    wan="02:56:58:00:00:02"
    for field in ("uid","gid"):
        subprocess.run(["debugfs","-w","-R",f"set_inode_field /.verizonx-v2-lab {field} 65534",state],check=True)
    a,b=socket.socketpair()
    c,d=socket.socketpair()
    p=vm.boot(root,"router",[(c,wan),(a,lan)])
    try:
        wait("VX_PORTS_OK",360)
        wait("VX_VLAN_UP",180)
        for _ in range(20):
            console()
            send("echo VX_TTY_''READY")
            time.sleep(1)
            if "VX_TTY_READY" in output():
                break
        else:
            raise RuntimeError("guest console unavailable")
        send("ls -l /sys/class/ieee80211; lsmod | grep -E 'mac802|cfg802|hwsim'; dmesg | grep -Ei 'hwsim|cfg802|mac802|wireless|unknown symbol'; cat /sys/module/mac80211_hwsim/parameters/radios")
        send("ip -br link; iw dev; ls /tmp/vx-*.conf; logread | grep -Ei 'error|invalid|fail|hostapd|supplicant' | tail -14")
        send("for i in $(seq 1 40);do test -s /tmp/vx-ap.conf && test -s /tmp/vx-wan.conf && iw dev wlan0 info | grep -q 'type AP' && { echo VX_AP_''READY;break; };sleep 1;done")
        wait("VX_AP_READY",120)
        # Simulate only the upstream ISP and phone. procd owns wlan0 and vxwan1.
        if not peer: send("iw phy phy1 interface add wlan1 type managed; iw phy phy3 interface add wlan3 type managed")
        send("umask 077; sed -e 's/interface=wlan0/interface=wlan3/' -e '/^bridge=/d' -e 's/^ssid2=.*/ssid=VX-ISP/' -e '/^wpa_passphrase=/d' /tmp/vx-ap.conf >/tmp/isp")
        send("echo wpa_passphrase=$(cat /etc/vx-wan.key) >>/tmp/isp")
        if not peer: send("hostapd -B /tmp/isp || echo VX_PEER_FAILED")
        send("sed -e 's/VX-ISP/VM/' -e '/psk=/d' -e '/sae_password=/d' -e '/^}/d' /tmp/vx-wan.conf >/tmp/phone")
        auth="sae_password" if mode=="wpa3" else "psk"
        send(f"""echo ' {auth}="'$(cat /etc/vx-ap.key)'"' >>/tmp/phone""")
        send("echo '}' >>/tmp/phone")
        if not peer: send("wpa_supplicant -B -i wlan1 -D nl80211 -c /tmp/phone || echo VX_PEER_FAILED")
        if peer:
            send("sh /etc/verizonx/forward || echo VX_FORWARD_FAILED")
        else:
            send("for i in $(seq 1 40);do iw dev vxwan1 link | grep -q 'SSID: VX-ISP' && iw dev wlan1 link | grep -q 'SSID: VM' && { echo VX_RADIOS_''PAIRED;break; };sleep 1;done")
        wait("VX_RADIOS_PAIRED",180)
        if peer:
            wait("VX_FORWARDED",180)
            wait("VX_CAPTIVE_AGAIN",120)
            print("PASS captive -> simulated paid wireless forwarding -> captive")
        send("for i in $(seq 1 40);do test -d /sys/class/net/vxlan0/brif/wlan0 && wget -qO- http://127.0.0.1:8788/api/v2/bootstrap | grep -q configured && { echo VX_RADIO_''GATEWAY;break; };sleep 1;done")
        wait("VX_RADIO_GATEWAY",140)
        print("PASS",image.name,mode,"procd AP, bridged LAN, gateway API, client association and wireless WAN association")
    except Exception:
        print(output()[-5500:])
        raise
    finally:
        vm.stop(p)
        for sock in (a,b,c,d):sock.close()


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx-wifi-") as tmp:
        run(Path(sys.argv[1]),Path(tmp),sys.argv[2],*sys.argv[3:])
