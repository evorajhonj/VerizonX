"""Exercise a private single-use firmware disk; never accept a device."""
from pathlib import Path
import sys, os, subprocess, time, socket, ssl, urllib.request, json, stat
disk, mode, out = Path(sys.argv[1]),sys.argv[2],Path(sys.argv[3])
assert disk.is_absolute() and stat.S_ISREG(disk.lstat().st_mode) and disk.parent==Path.cwd() and disk.name=="disk"
with socket.socket() as free:
    free.bind(("127.0.0.1",0))
    port=free.getsockname()[1]
log=out/f"ab-{mode}.log"
opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=ssl._create_unverified_context()))
for i in range(int(os.getenv("VX_TEST_START","0")),3):
    server,guest=socket.socketpair()
    cmd=[os.environ["QEMU"],"-L",os.environ["SEABIOS"],"-machine","pc,accel=tcg","-cpu","max,-lm","-m","768",
         "-display","none","-monitor","none","-serial","stdio","-no-reboot","-drive",f"file={disk},format=raw,if=ide",
         "-netdev",f"socket,id=wan,fd={guest.fileno()}","-device","e1000,romfile=,netdev=wan,mac=52:54:00:12:34:51",
         "-netdev",f"user,id=lan,restrict=on,net=10.15.0.0/24,host=10.15.0.2,hostfwd=tcp:127.0.0.1:{port}-10.15.0.1:8788",
         "-device","qemu-xhci,id=usb","-device","usb-net,netdev=lan,mac=52:54:00:12:34:52,bus=usb.0"]
    local=Path(f"boot{i}.log")
    with local.open("wb") as stream:
        p=subprocess.Popen(cmd,pass_fds=(guest.fileno(),),stdin=subprocess.DEVNULL,stdout=stream,stderr=subprocess.STDOUT)
        try:
            for step in range(300):
                time.sleep(1)
                txt=local.read_text(errors="replace")
                if step%6==0:log.write_text(txt)
                if "VX_AB rejected" in txt or ("AB boot stopped" in txt and "VX_AB armed" not in txt): raise RuntimeError(txt[-500:])
                if p.poll() is not None:break
                if i==1 and mode=="interrupt" and "VX_GRUB slot=3 trial=1" in txt:
                    p.kill()
                    break
                if i==2 and "VX_AB slot=" in txt:
                    try:
                        req=urllib.request.Request(f"https://127.0.0.1:{port}/api/v2/bootstrap",headers={"Host":"10.15.0.1:8788"})
                        with opener.open(req,timeout=1.5) as r: assert json.load(r)["configured"] is True
                        print("admin HTTPS OK",flush=True)
                        break
                    except OSError:pass
            else: raise RuntimeError(txt[-600:])
        finally:
            if p.poll() is None:p.terminate()
            p.wait(10)
            guest.close();server.close()
            txt=local.read_text(errors="replace")
            log.write_text(txt)
            (out/f"ab-{mode}-{i}.log").write_text(txt)
    expected=["VX_AB armed",{"live":"VX_AB committed","test":"VX_AB committed","interrupt":"VX_GRUB slot=3 trial=1","failure":"VX_AB rollback"}[mode],"VX_AB slot=3 build=62" if mode in ("test","live") else "VX_AB slot=2 build=61"][i]
    assert expected in txt,(expected,txt[-500:])
    print(mode,expected,flush=True)
with disk.open("rb") as src,open("state.img","wb") as dst:
    src.seek(493568*512)
    for _ in range(512):dst.write(src.read(1024*1024))
assert subprocess.check_output(["debugfs","-R","cat /live/test-marker","state.img"]).strip()==b"preserve-this-record"
print("state marker preserved")
import sqlite3
subprocess.run(["debugfs","-R","dump /live/.verizonx-v2-lab/lab-v2.sqlite3 sample.db","state.img"],check=True)
with sqlite3.connect("file:sample.db?mode=ro",uri=True) as c:
    assert c.execute("PRAGMA integrity_check").fetchone()==("ok",)
    assert not c.execute("PRAGMA foreign_key_check").fetchall()
    for query,expected in [
        ("username FROM owner",("bench",)),
        ("remaining,paused FROM customers WHERE id='bench'",(4321000,1)),
        ("cents,seconds FROM receipts WHERE lease='sale'",(500,3600)),
        ("minutes FROM vouchers WHERE digest='bench-voucher'",(75,)),
        ("minutes FROM tariffs WHERE pulses=1",(19,))]:
        actual=c.execute("SELECT "+query).fetchone()
        assert actual==expected,(query,actual,expected)
print("PASS", mode, "owner, time, receipt, voucher, tariff, DB integrity",flush=True)
