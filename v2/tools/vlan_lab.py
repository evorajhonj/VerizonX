"""Disposable VLAN planner and DHCP verification. No physical interface mode."""
from contextlib import ExitStack
from dataclasses import dataclass
from ipaddress import IPv4Network
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import time

import net_lab as lab


@dataclass(frozen=True)
class Segment:
    tag: int
    role: str
    subnet: str
    first: int
    last: int

    @property
    def network(self):
        return IPv4Network(self.subnet)

    def validate(self):
        if type(self.tag) is not int or not 1 <= self.tag <= 4094 or self.tag == 15:
            raise ValueError("invalid or management tag")
        if self.role not in ("wan","lan","bridge"):
            raise ValueError("invalid role")
        if self.network.prefixlen != 24 or not self.network.subnet_of(IPv4Network("10.0.0.0/8")):
            raise ValueError("lab requires private 10.x.x.0/24")
        if self.network.overlaps(IPv4Network("10.15.0.0/30")):
            raise ValueError("management range")
        if not (type(self.first) is int and type(self.last) is int and 2 <= self.first <= self.last <= 254):
            raise ValueError("invalid pool")


def validate(segments):
    if not 1 <= len(segments) <= 8:
        raise ValueError("expected one to eight segments")
    for s in segments:
        s.validate()
    if len({s.tag for s in segments}) != len(segments) or len({s.network for s in segments}) != len(segments):
        raise ValueError("duplicate tag or subnet")
    if sum(s.role=="wan" for s in segments)>1:
        raise ValueError("only one WAN allowed")


def vlan(cmd, parent, tag):
    dev="tag"+str(tag)
    cmd("ip","link","add","link",parent,"name",dev,"type","vlan","id",str(tag))
    cmd("ip","link","set",dev,"up")
    return dev


def exercise(segments):
    validate(segments)
    lab.check_isolation()
    cache=Path.home()/".cache/verizonx-v2-lab/usr"
    dns=shutil.which("dnsmasq") or str(cache/"sbin/dnsmasq")
    bb=shutil.which("busybox") or str(cache/"bin/busybox")
    run=lab.run
    with tempfile.TemporaryDirectory(prefix="vx-tags-") as tmp, ExitStack() as stack:
        lab.stack=stack
        ns=lab.namespace()
        def remote(*args):
            return run(*lab.enter(ns),*args)
        run("ip","link","add","trunk","type","veth","peer","name","peer")
        stack.callback(run,"ip","link","del","trunk")
        run("ip","link","set","peer","netns",str(ns))
        run("ip","link","set","trunk","up")
        remote("ip","link","set","peer","up")
        script=Path(tmp)/"lease"
        script.write_text('#!/bin/sh\nif [ "$1" = bound ]; then echo "$ip $router"; fi\n')
        script.chmod(0o700)
        clients=[]
        for s in segments:
            dev=vlan(run,"trunk",s.tag)
            vlan(remote,"peer",s.tag)
            interface=dev
            if s.role=="bridge":
                interface="br"+str(s.tag)
                run("ip","link","add",interface,"type","bridge")
                stack.callback(run,"ip","link","del",interface)
                run("ip","link","set",dev,"master",interface)
                run("ip","link","set",interface,"up")
            wan=s.role=="wan"
            server=lab.enter(ns) if wan else []
            net=s.network
            run(*server,"ip","addr","add",str(net[1])+"/24","dev",interface)
            proc=lab.launch(*server,dns,"--no-daemon","--user=root","--group=root","--port=0",
                "--conf-file=/dev/null","--bind-interfaces","--interface="+interface,
                f"--dhcp-range={net[s.first]},{net[s.last]},255.255.255.0,10m",
                f"--dhcp-leasefile={tmp}/{s.tag}.leases")
            clients.append((s,dev,run if wan else remote,proc))
        time.sleep(.3)
        for s,dev,cmd,proc in clients:
            if proc.poll() is not None:
                raise RuntimeError("DHCP server failed")
            offer=cmd(bb,"udhcpc","-f","-n","-q","-T","1","-t","4","-i",dev,"-s",str(script))
            addr,router=offer.split()[-2:]
            if router!=str(s.network[1]) or addr not in {str(s.network[i]) for i in range(s.first,s.last+1)}:
                raise RuntimeError("lease crossed VLAN boundary")
            print("PASS",s.role,s.tag,addr,router)
    if {x["ifname"] for x in json.loads(run("ip","-j","link"))}!={"lo"}:
        raise RuntimeError("rollback left interfaces")
    print("PASS temporary VLAN rollback")


if __name__=="__main__":
    if len(sys.argv)==1:
        if os.getuid()==0:
            raise SystemExit("Run as an unprivileged VM user")
        for key in ("net","user"):
            os.environ["VX_BEFORE_"+key]=os.readlink("/proc/self/ns/"+key)
        os.execvp("unshare",["unshare","-Urn",sys.executable,"-B",__file__,"isolated"])
    plan=[Segment(101,"wan","10.1.1.0/24",10,19),Segment(202,"lan","10.2.2.0/24",20,29),
          Segment(303,"bridge","10.3.3.0/24",30,39)]
    for invalid in [plan+[plan[0]], [Segment(15,"lan","10.1.1.0/24",2,5)],
                    [Segment(1,"lan","10.15.0.0/24",2,5)], [Segment(1,"lan","10.5.0.0/24",50,2)]]:
        try:
            validate(invalid)
        except ValueError:
            continue
        raise AssertionError("invalid VLAN configuration accepted")
    exercise(plan)
