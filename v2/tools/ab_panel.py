"""Run only on temporary regular files, never on host disks or bridged NICs."""
import ctypes, gzip, os, secrets, shutil, socket, sqlite3, ssl, subprocess, tempfile, time, urllib.request, json
from pathlib import Path
tools=Path(__file__).resolve().parent
monitor_only=os.environ.get("VX_MONITOR_TEST")=="1"
out=tools.parent/"artifacts/eee"/("monitor-test" if monitor_only else "kernel-test")
out.mkdir(exist_ok=True)
password=secrets.token_hex(16).encode()
os.environ["VX_PASSWORD"]=password.decode()
os.environ["NODE_PATH"]=str(Path.home()/".cache/verizonx-v2-ui/node_modules")
work=Path(tempfile.mkdtemp())
print("Working in",work,flush=True)
os.chdir(work)
disk=work/"disk"
wan_test=monitor_only and os.environ.get("VX_WAN_TEST")=="1"
with gzip.open(out.parent/("VerizonX-eee-i686-mobile67.img.gz" if wan_test else ("VerizonX-eee-ab-monitor.img.gz" if monitor_only else "VerizonX-eee-ab-94-lab.img.gz"))) as src,disk.open("xb") as dst:shutil.copyfileobj(src,dst)
salt=secrets.token_bytes(16)
encoded=ctypes.create_string_buffer(256)
fn=ctypes.CDLL("libargon2.so.1").argon2id_hash_encoded
fn.argtypes=[ctypes.c_uint32]*3+[ctypes.c_void_p,ctypes.c_size_t]*2+[ctypes.c_size_t,ctypes.c_void_p,ctypes.c_size_t]
assert fn(2,19456,1,password,len(password),salt,len(salt),32,encoded,256)==0
shutil.copyfile(out.parent/"test-data/lab-v2.sqlite3","sample.db")
with sqlite3.connect("sample.db") as db:
    db.execute("UPDATE owner SET password_hash=?",(encoded.value.decode(),))
db.close()
def state():
    with disk.open("rb") as src,open("state.img","wb") as dst:
        src.seek(493568*512)
        shutil.copyfileobj(src,dst)
state()
def debug(cmd):
    return subprocess.check_output(["debugfs","-w","-R",cmd,"state.img"],stderr=subprocess.DEVNULL)
debug("mkdir /live/.verizonx-v2-lab")
path="/live/.verizonx-v2-lab/lab-v2.sqlite3"
fresh=wan_test and os.environ.get("VX_FIRST_SETUP")=="1"
if not fresh:
    debug("write sample.db "+path)
    debug("set_inode_field "+path+" uid 65534")
with disk.open("r+b") as dst,open("state.img","rb") as src:
    dst.seek(493568*512)
    shutil.copyfileobj(src,dst)

def boot(mode):
    with socket.socket() as free:
        free.bind(("127.0.0.1",0));port=free.getsockname()[1]
    cmd=[os.environ["QEMU"],"-L",os.environ["SEABIOS"],"-machine","pc,accel=tcg","-cpu","max,-lm","-m","768",
        "-display","none","-monitor","unix:mon,server=on,wait=off","-serial","stdio","-no-reboot","-drive",f"file={disk},format=raw,if=ide",
        "-netdev","user,id=wan,net=192.168.81.0/24,ipv6=off"+("" if mode=="stage" and (not monitor_only or wan_test) else ",restrict=on"),
        "-device","e1000,romfile=,netdev=wan,mac=52:54:00:12:34:51",
        "-netdev",f"user,id=lan,restrict=on,net=10.15.0.0/24,host=10.15.0.2,hostfwd=tcp:127.0.0.1:{port}-10.15.0.1:8788",
        "-device","qemu-xhci,id=usb"]
    if monitor_only: cmd+=["-chardev","null,id=coin","-device","usb-serial,chardev=coin,always-plugged=on,bus=usb.0"]
    if monitor_only and os.environ.get("VX_SHARED_TEST")=="1":
        with socket.socket() as free:
            free.bind(("127.0.0.1",0)); http=free.getsockname()[1]
        os.environ["VX_HTTP_PORT"]=str(http)
        cmd=[s.replace("10.15.0.0/24,host=10.15.0.2","10.0.0.0/24,host=10.0.0.20").replace(
            "-10.15.0.1:8788",f"-10.0.0.1:443,hostfwd=tcp:127.0.0.1:{http}-10.0.0.1:80") for s in cmd]
    if wan_test:
        cmd=[s.replace("192.168.81.0/24","192.168.254.0/24,host=192.168.254.254") for s in cmd]
    adapter="usb-net,netdev=lan,mac=52:54:00:12:34:52,bus=usb.0"
    if mode!="stage":cmd+=["-device",adapter]
    log=Path(mode+".log")
    def monitor(line):
        with socket.socket(socket.AF_UNIX) as s:
            s.connect("mon");s.recv(1024);s.sendall((line+"\n").encode());time.sleep(.5)
            data=s.recv(16384)
            if b"Error" in data:print(data[-200:])
    with log.open("wb") as stream:
        p=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=stream,stderr=subprocess.STDOUT)
        try:
            plugged=False
            for i in range(270):
                time.sleep(1)
                txt=log.read_text(errors="replace")
                if i%6==0:shutil.copyfile(log,out/log.name)
                if p.poll() is not None:break
                if mode=="stage" and not plugged and "VX_AB slot=" in txt:
                    time.sleep(9)
                    monitor("screendump missing.ppm")
                    monitor("device_add "+adapter)
                    plugged=True
                    print("Attached USB LAN after boot",flush=True)
                if mode=="cut" and "VX_GRUB slot=3 trial=1" in txt:
                    p.kill();break
                if mode in ("stage","new","old") and "vxwan0: renamed" in txt:
                    try:
                        req=urllib.request.Request(f"https://127.0.0.1:{port}/api/v2/bootstrap",headers={"Host":"10.0.0.1" if os.environ.get("VX_HTTP_PORT") else "10.15.0.1:8788"})
                        with urllib.request.urlopen(req,timeout=2,context=ssl._create_unverified_context()) as r: assert json.load(r)["configured"] != fresh
                    except OSError:continue
                    time.sleep(6)
                    if wan_test:
                        for _ in range(60):
                            if "WAN lease active" in log.read_text(errors="replace"):break
                            time.sleep(1)
                        else:raise RuntimeError("no initial DHCP lease")
                        monitor("set_link wan off")
                        time.sleep(9)
                        monitor("set_link wan on")
                        for _ in range(50):
                            if log.read_text(errors="replace").count("WAN lease active")>=2:break
                            time.sleep(1)
                        else:raise RuntimeError("no DHCP recovery")
                        print("PASS: WAN lease renewed after disconnect")
                        time.sleep(6)
                    monitor("screendump "+mode+".ppm")
                    # Never automatically repeat a potentially successful staging POST.
                    for retry in range(1 if mode == "stage" else 3):
                        if subprocess.run(["node",tools/"ab_panel.cjs",str(port),mode,out],timeout=360).returncode==0:break
                        if mode != "stage":time.sleep(12)
                    else:raise RuntimeError("admin action failed")
                    time.sleep(6)
                    break
            else:raise RuntimeError(txt[-400:])
        finally:
            if p.poll() is None:p.terminate()
            p.wait(12)
            shutil.copyfile(log,out/log.name)
    txt=log.read_text(errors="replace")
    kernel="6.12.112" if monitor_only or mode in ("trial","new") else "6.12.94"
    if mode=="cut":assert "VX_GRUB slot=3 trial=1" in txt
    if mode!="cut":assert "Linux version "+kernel in txt,mode
    if mode.startswith("arm"):assert "VX_AB armed" in txt
    if mode=="trial":assert "VX_AB committed" in txt
    print(mode,"passed",flush=True)
boot("stage")
if monitor_only: raise SystemExit(0)
state()
debug("dump /live/pending.vxb staged.vxb")
import hashlib
assert hashlib.sha256(Path("staged.vxb").read_bytes()).hexdigest()=="4feb9e9401c5ded09b1778765df58d0b623918853692e26ae88853219eb5a166"
shutil.copyfile(disk,"staged.img")
def compare(mode):
    state()
    debug("dump "+path+" "+mode+".db")
    with sqlite3.connect(mode+".db") as db:
        assert db.execute("PRAGMA integrity_check").fetchone()==("ok",)
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        db.execute("attach 'sample.db' as baseline")
        for table in ["owner","receipts","vouchers","tariffs","settings","stations"]:
            assert db.execute("SELECT * FROM "+table).fetchall()==db.execute("SELECT * FROM baseline."+table).fetchall(),table
        assert db.execute("SELECT remaining,paused FROM customers WHERE id='bench'").fetchone()==(4321000,1)
    print("PASS",mode,"SQLite integrity, foreign keys, owner, receipts, voucher, rates, settings, stations, paid time",flush=True)
for mode in ["arm","trial","new"]:boot(mode)
compare("new")
shutil.copyfile("staged.img",disk)
for mode in ["arm2","cut","old"]:boot(mode)
compare("old")
