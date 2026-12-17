"""Station VM reference runtime. No physical GPIO access, no host code execution."""
from pathlib import Path
import hashlib
import json
import os
import secrets
import subprocess
import tempfile
import time


def atomic(file,body):
    with tempfile.NamedTemporaryFile(dir=file.parent,delete=False) as tmp:
        tmp.write(body)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name,file)
    fd=os.open(file.parent,os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


class Station:
    def __init__(self,root,board,link,station,key):
        self.root=Path(root)
        self.root.mkdir(mode=0o700,exist_ok=True)
        self.board,self.link,self.station,self.key=board,link,station,key
        self.active=self.root/"active"
        self.pending=self.root/"outbox"
        self.started=time.monotonic()
        self.state=None
        self.ready_at=None
        self.sequence=0
        self.program=["edge","debounce","map","deliver"]
        if self.active.exists():
            record=json.loads(self.active.read_text())
            if record["slot"] not in ("A","B"): raise ValueError("slot")
            self.sequence,self.program=self.verify((self.root/record["slot"]).read_bytes(),record["release"])
        self.ready=False

    def verify(self,image,release):
        seq,digest=release.split(":")
        if len(image)>4*1024*1024 or hashlib.sha256(image).hexdigest()!=digest:
            raise ValueError("digest")
        with tempfile.TemporaryDirectory() as temp:
            body=Path(temp)/"body"
            sig=Path(temp)/"sig"
            sig.write_bytes(image[:64])
            body.write_bytes(image[64:])
            result=subprocess.run(["openssl","pkeyutl","-verify","-rawin","-pubin","-inkey",str(self.key),
                 "-in",str(body),"-sigfile",str(sig)],capture_output=True,timeout=5)
            if result.returncode:
                raise ValueError("signature")
        data=json.loads(image[64:])
        if data.get("target")!="vx-reader-vm-v1" or data["board"]!=self.board or str(data["sequence"])!=seq:
            raise ValueError("incompatible reader")
        program=data["program"]
        if program not in (["edge","debounce","map","deliver"],["edge","debounce","map","audit","deliver"]):
            raise ValueError("boot self-test")
        return int(seq),program

    def install(self,download):
        if not self.state or not self.state["online"] or self.state["lease"] or self.pending.exists():
            raise ValueError("station busy")
        release=self.state.get("release")
        if not release or int(release.split(":")[0])<=self.sequence:
            return False
        image=download(release.split(":")[1])
        seq,program=self.verify(image,release)
        slot="B" if self.active.exists() and json.loads(self.active.read_text())["slot"]=="A" else "A"
        atomic(self.root/slot,image)
        self.verify((self.root/slot).read_bytes(),release)
        atomic(self.active,json.dumps(dict(slot=slot,release=release)).encode())
        self.sequence,self.program=seq,program
        return True

    def heartbeat(self,send,now):
        previous=(self.state or {}).get("lease")
        self.ready=False
        self.state=None
        hardware=dict(board=self.board,interface=self.link,firmware=str(self.sequence),
                      uptime=int(time.monotonic()-self.started))
        state=send(dict(station=self.station,hardware=hardware))
        cfg=state["profile"]
        if not cfg or (cfg["board"],cfg["link"])!=(self.board,self.link):
            raise ValueError("profile mismatch")
        self.state=state
        self.seen=now
        self.last=cfg
        if not state["online"] or not state["lease"]:
            self.ready_at=None
        elif previous!=state["lease"] or self.ready_at is None:
            self.ready_at=now+cfg["delay"]
        return self.outputs(now)

    def outputs(self,now):
        cfg=(self.state or {}).get("profile") or getattr(self,"last",{})
        self.last=cfg
        self.ready=bool(self.state and self.ready_at is not None and self.ready_at<=now<=self.seen+2500
                        and not self.pending.exists())
        return dict(enabled=self.ready,relay=self.ready!=cfg.get("relay_low",True),
                    led=self.ready and cfg.get("led",False),reject=not self.ready and cfg.get("quick",True))

    def capture(self,events,now,note=False):
        if not self.outputs(now)["enabled"] or not 1<=len(events)<=500:
            raise ValueError("reader inhibited")
        cfg=self.state["profile"]
        if note and not cfg["notes"]:
            raise ValueError("notes disabled")
        if getattr(self,"last_lease",None)==self.state["lease"] and events[0][0]<=self.last_event: raise ValueError("overlapping trace")
        trace=events
        count=0
        for opcode in self.program:
            if opcode=="edge":
                previous={"up":1,"down":0,"none":None}[cfg["bias"]]
                trace=[]
                last=self.ready_at
                for at,level in events:
                    if type(at)!=int or not last<=at<=now or level not in (0,1):
                        raise ValueError("trace")
                    last=at
                    if cfg["mode"]=="serial":
                        if level==0: trace.append(at)
                    elif previous is not None and previous!=level and level==int(cfg["edge"]=="rising"):
                        trace.append(at)
                    previous=level
            elif opcode=="debounce":
                gap=cfg["note_gap" if note else "debounce"]
                last=None
                for at in trace:
                    if last is None or at-last>=gap:
                        count+=1
                        last=at
            elif opcode=="map":
                counts=self.state["counts"]
                if note:
                    count=counts[cfg["note_counts"].index(count)]
                if count not in counts:
                    raise ValueError("unmapped count")
            elif opcode=="audit":
                atomic(self.root/"last-event",json.dumps(dict(note=note,count=count)).encode())
            elif opcode=="deliver":
                packet=dict(station=self.station,burst=dict(event=secrets.token_hex(16),lease=self.state["lease"],pulses=count))
                atomic(self.pending,json.dumps(packet).encode())
                self.last_lease=packet["burst"]["lease"]
                self.last_event=events[-1][0]
                self.outputs(now)
                return packet

    def flush(self,send):
        packet=json.loads(self.pending.read_text())
        if packet["station"]!=self.station:
            raise ValueError("wrong station")
        receipt=send(packet)
        if not receipt.get("accepted"):
            raise ValueError("unconfirmed")
        self.pending.unlink()
        return receipt


def package(board,sequence,key,include_audit=True):
    if board not in ("ESP32","VX-USB") or not 1<=sequence<=4294967295:
        raise ValueError("unsupported board or sequence")
    program=["edge","debounce","map"]+(["audit"] if include_audit else [])+["deliver"]
    body=json.dumps(dict(target="vx-reader-vm-v1",board=board,sequence=sequence,program=program),
                    sort_keys=True,separators=(",",":")).encode()
    with tempfile.TemporaryDirectory() as tmp:
        src=Path(tmp)/"program"
        src.write_bytes(body)
        signature=subprocess.check_output(["openssl","pkeyutl","-sign","-rawin","-inkey",key,"-in",src],timeout=5)
    if len(signature)!=64:
        raise ValueError("Ed25519 signature required")
    return signature+body


def main():
    import argparse
    import http.client
    import re
    import ssl
    parser=argparse.ArgumentParser(description=__doc__)
    actions=parser.add_subparsers(dest="action",required=True)
    sign=actions.add_parser("package")
    sign.add_argument("--private",type=Path,required=True)
    sign.add_argument("--sequence",type=int,required=True)
    sign.add_argument("--out",type=Path,required=True)
    sign.add_argument("--no-audit",action="store_true")
    agent=actions.add_parser("sync")
    agent.add_argument("--ca",required=True)
    agent.add_argument("--public",type=Path,required=True)
    agent.add_argument("--station",type=int,required=True)
    agent.add_argument("--link",choices=["lan","wifi"],required=True)
    agent.add_argument("--state",type=Path,required=True)
    for cmd in [sign,agent]:
        cmd.add_argument("--board",choices=["ESP32","VX-USB"],required=True)
    args=parser.parse_args()
    if args.action=="package":
        image=package(args.board,args.sequence,args.private,not args.no_audit)
        digest=hashlib.sha256(image).hexdigest()
        args.out.mkdir(parents=True,exist_ok=True)
        atomic(args.out/digest,image)
        print(json.dumps(dict(sequence=args.sequence,board=args.board,digest=digest)))
        return
    token=os.environ.pop("VX_READER_TOKEN","")
    if not re.fullmatch("[0-9a-f]{64}",token):
        parser.error("set VX_READER_TOKEN to an approved reader token")
    ctx=ssl.create_default_context(cafile=args.ca)
    def request(port,path,payload=None):
        conn=http.client.HTTPSConnection("10.15.0.1" if port==8788 else "127.0.0.1",port,context=ctx,timeout=5)
        try:
            if payload is None:
                conn.request("GET",path)
            else:
                conn.request("POST",path,json.dumps(payload),{"Authorization":"Bearer "+token,
                    "X-VX2":"local","Content-Type":"application/json"})
            reply=conn.getresponse()
            if reply.status!=200:
                raise ValueError("reader request refused")
            data=reply.read(4194305)
            if len(data)>4194304:
                raise ValueError("reader response too large")
            return data
        finally:
            conn.close()
    def send(packet):
        return json.loads(request(8788,"/api/v2/reader",packet))
    def download(digest):
        if not re.fullmatch("[a-f0-9]{64}",digest):
            raise ValueError("invalid package ID")
        # The VM mirror never receives a reader credential.
        return request(9443,"/"+digest)
    station=Station(args.state,args.board,args.link,args.station,args.public)
    if station.pending.exists():
        station.flush(send)
    station.heartbeat(send,0)
    if station.state["release"] and station.state["online"] and station.install(download):
        station.heartbeat(send,int((time.monotonic()-station.started)*1000))
    print(json.dumps(dict(sequence=station.sequence,online=station.state["online"],station=args.station)))


if __name__=="__main__":
    main()
