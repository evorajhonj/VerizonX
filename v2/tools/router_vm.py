#!/usr/bin/env python3
"""Three disconnected QEMU machines. Links are unnamed socket pairs, never host NICs."""
from provision_vm import provision as bios, OFFSET, MIB
from efi_vm import provision as efi
import re
import os
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time


uefi=bool(os.getenv("OVMF"))
provision=efi if uefi else bios


def boot(root,role,links,*,usb_reader=False):
    disk=root/(role+".img")
    if not disk.exists():
        if role=="router":
            size=int(os.getenv("VX_ROOT_MIB","512"))
            if not 128 <= size <= 8192:
                raise ValueError("unsupported virtual disk size")
            provision(Path(sys.argv[1]),disk,128)
            with disk.open("r+b") as fresh:
                fresh.truncate(disk.stat().st_size+(size-128)*MIB)
        else:
            shutil.copyfile(root/"base.img", disk)
    cmd=[os.environ.get("QEMU","qemu-system-x86_64"),"-machine","pc,accel=tcg","-cpu","max",
         "-m","384","-display","none","-monitor","none","-serial","stdio","-no-reboot",
         "-drive",f"file={disk},format=raw,if=none,id=vxdisk",
         "-device","ide-hd,drive=vxdisk"+(",model=VX14-ROUTER" if role=="router" else "")]
    if role=="router" and (root/"data.img").exists():
        data=root/"data.img"
        if not data.is_file() or data.is_symlink():
            raise ValueError("VM state must be a regular file")
        cmd+=["-drive",f"file={data},format=raw,if=none,id=vxdata","-device","ide-hd,drive=vxdata,model=VX17-STATE"]
    if uefi:
        fw=Path(os.environ["OVMF"])
        prefix="OVMF32" if (fw/"OVMF32_CODE_4M.fd").is_file() else "OVMF"
        nvram=root/(role+".fd")
        if not nvram.exists():
            shutil.copyfile(fw/(prefix+"_VARS_4M.fd"),nvram)
        cmd+=["-drive",f"if=pflash,format=raw,unit=0,readonly=on,file={fw}/{prefix}_CODE_4M.fd",
              "-drive",f"if=pflash,format=raw,unit=1,file={nvram}"]
    if os.environ.get("SEABIOS"):
        cmd+=["-L",os.environ["SEABIOS"]]
    nic=os.getenv("VX_VM_NIC","e1000")
    if nic not in ("e1000","rtl8139","virtio-net-pci"):
        raise ValueError("unsupported VM NIC model")
    for i,(sock,mac) in enumerate(links):
        cmd+=["-netdev",f"socket,id=link{i},fd={sock.fileno()}","-device",f"{nic},romfile=,netdev=link{i},mac={mac}"]
    if usb_reader:
        cmd+=["-device","qemu-xhci,id=vxusb","-chardev","null,id=coin",
              "-device","usb-serial,chardev=coin,always-plugged=on,bus=vxusb.0"]
    if not links:
        cmd+=["-nic","none"]
    with (root/(role+".log")).open("wb") as log:
        return subprocess.Popen(cmd,pass_fds=tuple(s.fileno() for s,_ in links),
                    stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.PIPE)


def stop(p):
    if p.poll() is None:
        p.terminate()
        try:
            p.wait(8)
        except subprocess.TimeoutExpired:
            p.kill()
            p.wait()


def grow(root):
    if int(os.getenv("VX_ROOT_MIB","512"))==128:
        return
    guest=boot(root,"router",[])
    try:
        code=guest.wait(timeout=180)
        log=(root/"router.log").read_text(errors="replace")
        if code or "VX_DISK_GROWN" not in log:
            raise RuntimeError("expected a single expansion reboot: "+log[-1300:])
        if uefi:
            report=subprocess.check_output(["sgdisk","-v",root/"router.img"],text=True)
            if "No problems found" not in report:
                raise RuntimeError(report)
            print("PASS: in-guest GPT expansion and matching secondary CRCs",flush=True)
            return
        with (root/"router.img").open("rb") as f:
            mbr=f.read(512)
        with (root/"base.img").open("rb") as f:
            before=bytearray(f.read(512))
        before[474:478]=(int(os.getenv("VX_ROOT_MIB","512"))*2048).to_bytes(4,"little")
        if before!=mbr:
            raise RuntimeError("unexpected MBR change")
        print("PASS: guest expanded fresh partition before overlay creation",flush=True)
    finally:
        stop(guest)


def probe_interval(last, now, wall_last, wall_now):
    elapsed = now - last
    real = wall_now - wall_last
    if elapsed > 60 or real > 60:
        raise RuntimeError("probe gap exceeded 60 seconds")
    if elapsed < 0 or real < 0 or abs(real - elapsed) > 5:
        raise RuntimeError("clock discontinuity during endurance run")


def watch_seen(path, number, offset):
    """Only read recent output from this probe, not the entire endurance log."""
    with path.open("rb") as stream:
        stream.seek(max(offset, path.stat().st_size-16384))
        return ("VX_WATCH_"+str(number)).encode() in stream.read(16384).splitlines()


def cycle(root,second):
    guests={}
    def output(name):
        return (root/(name+".log")).read_text(errors="replace")
    try:
        a,b=socket.socketpair()
        c,d=socket.socketpair()
        cables=[(a,"02:56:58:00:00:01"),(c,"02:56:58:00:00:02")]
        # On reboot the kernel discovers the two cards in the opposite order.
        # The override variant also moves the two virtual cables to the opposite cards.
        swap=os.getenv("VX_TEST_SWAP")=="1"
        if second and swap:
            cables=[(c,cables[0][1]),(a,cables[1][1])]
        guests["router"]=boot(root,"router",cables[::-1] if second else cables)
        guests["origin"]=boot(root,"origin",[(d,"02:56:58:00:00:03")])
        guests["phone"]=boot(root,"phone",[(b,"02:00:00:00:00:02")])
        for s in a,b,c,d:
            s.close()
        for step in range(260):
            router=output("router")
            phone=output("phone")
            if step in (95,120,165) and os.getenv("VX_DIAGNOSTICS"):
                for role,g in guests.items():
                    g.stdin.write(b"\n")
                    g.stdin.flush()
                    time.sleep(3)
                    if role=="phone":
                        g.stdin.write(b"cat /etc/resolv.conf; nslookup portal.vx.test 192.0.2.1; wget -T 3 -O /tmp/check http://192.0.2.1:8080/; wget -T 3 -O /tmp/name http://portal.vx.test:8080/; echo VX_RESULT; grep buy /tmp/check | head -1\n")
                        g.stdin.flush()
                        continue
                    g.stdin.write(b"ip -br addr; ip route; ps |grep -E 'dnsmasq|verizonx';logread |grep -E 'verizonx|dnsmasq|vx-policy|Error|failed'|tail -18;cat /tmp/vx-dhcp.leases; echo VX_DIAG_END\n")
                    g.stdin.flush()
            if any(p.poll() is not None for p in guests.values()) or "VX2_GATEWAY_BOOT_FAILED" in router or "VX_CLIENT_FAILED" in phone or "VX_SERIAL_FAILED" in router:
                raise RuntimeError("guest failed")
            if "VX2_GATEWAY_BOOT_OK" in router and "VX_WAN_ORIGIN_OK" in router and "VX_LAN_DHCP_DNS_PORTAL_OK" in phone:
                if ("VX_DATABASE_REOPEN" in router)!=second:
                    raise RuntimeError("unexpected database state")
                sectors=int(os.getenv("VX_ROOT_MIB","512"))*2048
                if "VX_ROOT_SECTORS="+str(sectors) not in router or "VX_PORTS_OK" not in router:
                    raise RuntimeError("storage or role check failed")
                if "VX_MANAGEMENT_OK" not in phone or ("10.44.0.20 obtained" if second else "192.0.2.2 obtained") not in phone:
                    raise RuntimeError("management or reservation check failed")
                if second and not ("VX_DIRECT_UP" in router and "VX_UNTAGGED_TEST" in phone):
                    raise RuntimeError("expected untagged management")
                if (root/"data.img").exists() and "VX_STATE_MOUNTED" not in router:
                    raise RuntimeError("state disk missing")
                # Run qualification only on explicit request, never at normal startup.
                p=guests["router"]
                p.stdin.write(b"\n")
                p.stdin.flush()
                time.sleep(2)
                if "VX_SERIAL_5P_500C_3600S_OK" not in router:
                    p.stdin.write(b"/usr/bin/verizonx-gateway vm-serial-test\n")
                p.stdin.write(b"df -k / | tail -1 | awk '{print \"VX_OVERLAY_KIB=\" $2}'\n")
                p.stdin.flush()
                for _ in range(60):
                    time.sleep(1)
                    router=output("router")
                    if "VX_SERIAL_5P_500C_3600S_OK" in router and re.search(r"VX_OVERLAY_KIB=\d+",router):
                        break
                overlay=re.search(r"VX_OVERLAY_KIB=(\d+)",router)
                if not overlay or int(overlay[1]) < (sectors//2)*0.65:
                    raise RuntimeError("writable overlay too small")
                if "VX_DISK_GROWN" in router or "VX_WAN_LEASE_OK" not in router or "VX_SERIAL_5P_500C_3600S_OK" not in router:
                    raise RuntimeError("missing WAN or serial confirmation, or repeated growth")
                if uefi and "VX_EFI_OK" not in router:
                    raise RuntimeError("EFI marker missing")
                if not all(x in router for x in ("VX_SCHEDULE_OK","VX_SIGNED_ROLLBACK_OK","VX_RACE_16_OK","VX_HOTPLUG_OK","VX_BACKUP_RESET_RECOVERY_OK")):
                    raise RuntimeError("missing recovery or hotplug confirmation")
                if second and os.getenv("VX_BUNDLE"):
                    p.stdin.write(b"cat /etc/verizonx/slots.json\n")
                    p.stdin.flush()
                    time.sleep(3)
                    if "[17,17]" not in output("router"):
                        raise RuntimeError("OTA candidate not promoted")
                    print("PASS: signed trial promoted after reboot")
                if not second:
                    before=router.count("VX_WAN_LEASE_OK")
                    p.stdin.write(b"ip link set vxwan0 down; sleep 4; ip link set vxwan0 up\n")
                    p.stdin.flush()
                    for _ in range(40):
                        time.sleep(1)
                        current=output("router")
                        if "VX_WAN_LOST" in current and current.count("VX_WAN_LEASE_OK")>before:
                            break
                    else:
                        raise RuntimeError("WAN lease did not recover")
                    p.stdin.write(b"wget -T 4 -qO- http://198.51.100.2/\n")
                    p.stdin.flush()
                    for _ in range(12):
                        time.sleep(1)
                        if "VX_TEST_ORIGIN" in output("router"):
                            break
                    else:
                        raise RuntimeError("WAN remained unreachable after renewal")
                    print("PASS: carrier loss, DHCP reacquisition and origin recovery")
                print("PASS: HTTPS", "direct" if second else "VLAN", "DHCP, PTY, scheduled snapshot, race and rollback")
                def probe(cmd,marker):
                    env="VX_PREFIX=10.44.0 VX_FIRST=20 VX_POOL=48 " if second else ""
                    p.stdin.write((env+"verizonx-gateway "+cmd+"\n").encode())
                    p.stdin.flush()
                    for _ in range(135):
                        time.sleep(1)
                        if cmd.startswith("vm-probe-") and "power request failed" in output("router"):
                            raise RuntimeError("power request failed")
                        if marker in output("router"):
                            print("PASS:",marker,flush=True)
                            return
                    raise RuntimeError(cmd+" timeout")
                if second and os.getenv("VX_ACCESS")=="1":
                    phone_guest=guests["phone"]
                    phone_guest.stdin.write(b"\n")
                    phone_guest.stdin.flush()
                    time.sleep(2)
                    phone_guest.stdin.write(
                        b"nslookup ads.test 10.44.0.1 >/tmp/vx-deny 2>&1; cat /tmp/vx-deny\n"
                        b"wget -T 8 -O /tmp/vx-offer http://offers.test/ && grep -q VX_TEST_ORIGIN /tmp/vx-offer && echo VX_OFFER_''OK\n"
                    )
                    phone_guest.stdin.flush()
                    for _ in range(35):
                        if "VX_OFFER_OK" in output("phone") and "NXDOMAIN" in output("phone"):
                            break
                        time.sleep(1)
                    else:
                        raise RuntimeError("pre-login DNS and endpoint probe failed")
                    print("PASS: VM blocked DNS (NXDOMAIN) and pre-login endpoint via default resolver",flush=True)
                if os.getenv("VX_BUSINESS"):
                    probe("vm-business-reboot" if second else "vm-business","VX_BUSINESS_OK_"+str(int(second)))
                if os.getenv("VX_PRICING"):
                    if second:
                        probe("vm-pricing-reboot","VX_PRICING_OK_1")
                    else:
                        probe("vm-pricing","VX_PRICING_OK_0")
                if os.getenv("VX_CUSTOMERS"):
                    probe("vm-customer-reboot" if second else "vm-customers","VX_CUSTOMERS_OK_"+str(int(second)))
                if second and os.getenv("VX_SALE_CUT"):
                    probe("vm-recover-sale","VX_SALE_RECOVERY_OK")
                if second and os.getenv("VX_LOAD"):
                    probe("vm-load","VX_HTTP_112_OK")
                if second and os.getenv("VX_SOAK_SECONDS"):
                    duration=int(os.environ["VX_SOAK_SECONDS"])
                    start=time.monotonic()
                    print("BEGIN soak",duration,"seconds",time.strftime("%FT%TZ",time.gmtime()),flush=True)
                    checks=0
                    last=start
                    wall_start=wall_last=time.time()
                    while time.monotonic()-start<duration:
                        offsets={role:(root/(role+".log")).stat().st_size for role in ("router","phone")}
                        for role,cmd in [("router","wget -qO- http://127.0.0.1:8788/api/v2/bootstrap | grep -q configured"),("phone","wget -qO- http://portal.vx.test:8080/ | grep -q buy")]:
                            q=guests[role]
                            if checks==0 and role=="phone":
                                q.stdin.write(b"\n");q.stdin.flush();time.sleep(2)
                            q.stdin.write((cmd+" && echo VX_WATCH_''"+str(checks)+"\n").encode())
                            q.stdin.flush()
                        for _ in range(15):
                            time.sleep(1)
                            if all(watch_seen(root/(role+".log"),checks,offset) for role,offset in offsets.items()):
                                break
                        else:
                            raise RuntimeError("stability check failed")
                        current, wall_current = time.monotonic(), time.time()
                        probe_interval(last, current, wall_last, wall_current)
                        last, wall_last = current, wall_current
                        checks+=1
                        if checks==1 or checks%60==0:
                            print("HEARTBEAT",checks,int(last-start),time.strftime("%FT%TZ",time.gmtime()),flush=True)
                        time.sleep(3)
                    end, wall_end = time.monotonic(), time.time()
                    probe_interval(last, end, wall_last, wall_end)
                    if abs((end-start)-(wall_end-wall_start)) > 60:
                        raise RuntimeError("elapsed and wall time diverged")
                    print("PASS: stability",checks,"paired probes",int(time.monotonic()-start),"seconds",flush=True)
                print("PASS:",overlay[1],"KiB overlay, serial settlement, MAC roles, WAN DHCP, guest origin, LAN DHCP, DNS, portal and API;", "reopened database" if second else "fresh boot",flush=True)
                if not second:
                    wan,lan=("01","02") if swap else ("02","01")
                    if os.getenv("VX_BUNDLE"):
                        # The signed test payload is identical to the base app; transmit only signature + manifest.
                        with Path(os.environ["VX_BUNDLE"]).open("rb") as signed:
                            prefix=signed.read(64)+signed.readline(2048)
                        for pos in range(0,len(prefix),32):
                            part="".join("\\%03o"%v for v in prefix[pos:pos+32])
                            p.stdin.write(f"printf '{part}' >>/tmp/package\n".encode())
                            p.stdin.flush()
                            time.sleep(.2)
                        p.stdin.write(b"cat /tmp/package /usr/bin/verizonx-gateway >/etc/verizonx/pending.vxu\n")
                    profile=f"02:56:58:00:00:{wan} 02:56:58:00:00:{lan} 1"
                    p.stdin.write(b"echo '20 15 48 10.44.0 02:00:00:00:00:02' >/etc/verizonx/.verizonx-v2-lab/dhcp.conf\n")
                    if os.getenv("VX_ACCESS")=="1":
                        import json
                        rules={"version":1,"hosts":"offers.test 198.51.100.2","blocked":"ads.test","free":"198.51.100.2 tcp 80","reservations":"02:00:00:00:00:04 24"}
                        p.stdin.write(("echo '"+json.dumps(rules)+"' >/etc/verizonx/.verizonx-v2-lab/access.json\n").encode())
                    # Write the same owner profile format to this disposable guest only.
                    p.stdin.write(f"echo '{profile}' >/etc/verizonx/.verizonx-v2-lab/ports.conf\n".encode())
                elif os.getenv("VX_TEST_RECOVERY")=="1":
                    p.stdin.write(b"db=$(ls /tmp/vx-*/.verizonx-v2-lab/backups/*.sqlite3 | head -1);cp \"$db\" /etc/verizonx/pending-restore\n")
                    p.stdin.write(b"touch /etc/vx-recovery\n")
                if not second and os.getenv("VX_POWER_CUT")=="1":
                    p.stdin.write(b"sync; echo VX_CHECKPOINT_''DURABLE\n")
                    p.stdin.flush()
                    for _ in range(25):
                        time.sleep(1)
                        if "VX_CHECKPOINT_DURABLE" in output("router"):
                            break
                    else:
                        raise RuntimeError("checkpoint not durable")
                    if os.getenv("VX_SALE_CUT"):
                        probe("vm-cut","VX_SALE_BEFORE_COMMIT")
                    p.kill()
                    p.wait(12)
                    print("VM hard stop, no graceful shutdown",flush=True)
                    return
                if os.getenv("VX_POWER_API")=="1":
                    probe("vm-probe-halt" if second else "vm-probe-reboot","VX_POWER_ACK_HALT" if second else "VX_POWER_ACK_REBOOT")
                else:
                    p.stdin.write(b"sync; poweroff\n")
                    p.stdin.flush()
                if p.wait(60)!=0:
                    raise RuntimeError("unclean VM exit")
                return
            time.sleep(1)
        raise RuntimeError("VM startup timeout")
    except Exception:
        for role in guests:
            print(role,output(role)[-1350:])
        raise
    finally:
        for p in guests.values():
            stop(p)


def recovery(root):
    guest=boot(root,"router",[])
    try:
        def wait(marker):
            for _ in range(120):
                lines=(root/"router.log").read_text(errors="replace")
                if marker in lines:
                    return
                if guest.poll() is not None or "VX2_GATEWAY_BOOT_OK" in lines:
                    break
                time.sleep(1)
            raise RuntimeError("local recovery failed: "+lines[-1100:])
        wait("VX_RECOVERY_LOCAL_ONLY")
        guest.stdin.write(b"\n")
        guest.stdin.flush()
        time.sleep(3)
        guest.stdin.write(b"verizonx-gateway vm-maintenance factory-reset CONFIRM && test -d /etc/verizonx/previous && verizonx-gateway vm-maintenance recover CONFIRM && test -s /etc/verizonx/.verizonx-v2-lab/lab-v2.sqlite3 && echo VX_RECOVERY_''PASS\n")
        guest.stdin.flush()
        wait("VX_RECOVERY_PASS")
        guest.stdin.write(b"verizonx-gateway vm-maintenance restore-upload CONFIRM && test -s /etc/verizonx/before-restore/lab-v2.sqlite3 && test -s /etc/verizonx/.verizonx-v2-lab/lab-v2.sqlite3 && echo VX_RESTORE_''OK\n")
        guest.stdin.flush()
        wait("VX_RESTORE_OK")
        print("PASS: offline snapshot applied with pre-restore state retained")
        guest.stdin.write(b"sync; poweroff\n")
        guest.stdin.flush()
        if guest.wait(60)!=0:
            raise RuntimeError("recovery shutdown")
        print("PASS: offline recovery boot, reversible reset, database returned")
    finally:
        stop(guest)


if __name__=="__main__":
    with tempfile.TemporaryDirectory(prefix="vx17-") as t:
        root=Path(t)
        provision(Path(sys.argv[1]),root/"base.img",128)
        grow(root)
        if os.getenv("VX_SALE_CUT"):
            os.environ["VX_POWER_CUT"]="1"
        cycle(root,False)
        cycle(root,True)
        print("PASS: dual boot complete",flush=True)
        if os.getenv("VX_TEST_RECOVERY")=="1":
            recovery(root)
