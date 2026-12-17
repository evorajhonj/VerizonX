"""Optional, local stdio reports for a single explicitly selected VerizonX sales export.
No network, database, dynamic Python execution or model-supplied paths.
"""
import argparse
import csv
from datetime import date
import io
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

PROTOCOL = "2025-06-18"
FIELDS = ("Manila day","gross_cents","expenses_cents","shares_cents","net_cents")


def bounded(path, maximum):
    if path.is_symlink() or not path.is_file():
        raise ValueError("regular file required")
    with path.open("rb") as f:
        raw = f.read(maximum+1)
    if len(raw)>maximum:
        raise ValueError("oversized file")
    return raw


def load_sales(path):
    rows = csv.reader(io.StringIO(bounded(path,8192).decode("utf-8-sig")))
    if tuple(next(rows,[])) != FIELDS:
        raise ValueError("unexpected sales format")
    result = {}
    for day,gross,expenses,shares,net in rows:
        if len(result)>=7 or day in result or date.fromisoformat(day).isoformat()!=day:
            raise ValueError("invalid day")
        amounts = [int(x) for x in (gross,expenses,shares,net)]
        if any(abs(x)>10**15 for x in amounts) or min(amounts[:3])<0 or amounts[0]-amounts[1]-amounts[2]!=amounts[3]:
            raise ValueError("unreconciled sales")
        result[day]=dict(zip(FIELDS[1:],amounts))
    if not result:
        raise ValueError("empty report")
    return result


def extension(path,trust):
    # Only a signed selection of existing measures. No scripts, instructions or file references.
    raw=bounded(path,4096)
    signature=bounded(path.with_suffix(".sig"),64)
    with tempfile.TemporaryDirectory() as directory:
        root=Path(directory)
        (root/"card").write_bytes(raw)
        (root/"sig").write_bytes(signature)
        (root/"key").write_bytes(bounded(trust,1024))
        check=subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey","key","-rawin","-in","card","-sigfile","sig"],
                             cwd=root,capture_output=True,timeout=5)
        if check.returncode:
            raise ValueError("untrusted card")
    card=json.loads(raw)
    if set(card)!={"name","schema","measures"} or type(card["schema"]) is not int or card["schema"]!=1:
        raise ValueError("incompatible card")
    if not re.fullmatch("vx_[a-z0-9_]{1,32}",card["name"]) or not isinstance(card["measures"],list) or not card["measures"]:
        raise ValueError("bad card")
    if not set(card["measures"])<=set(FIELDS[1:]):
        raise ValueError("unknown measure")
    return card


def reject_constant(_):
    raise ValueError("non-finite input")


class Server:
    def __init__(self,sales,cards):
        self.ready=False
        self.started=False
        self.rows=sales
        self.tools={"vx_week":FIELDS[1:]}
        for card in cards:
            if card["name"] in self.tools:
                raise ValueError("duplicate tool")
            self.tools[card["name"]]=card["measures"]

    def request(self,msg):
        if not isinstance(msg,dict) or msg.get("jsonrpc")!="2.0":
            return {"jsonrpc":"2.0","id":None,"error":{"code":-32600,"message":"Invalid request"}}
        method=msg.get("method")
        if "id" not in msg:
            if method=="notifications/initialized" and self.started:
                self.ready=True
            return None
        reply={"jsonrpc":"2.0","id":msg["id"]}
        params=msg.get("params",{})
        if method=="initialize" and not self.started:
            self.started=True
            result={"protocolVersion":PROTOCOL,"capabilities":{"tools":{"listChanged":False}},
                    "serverInfo":{"name":"verizonx-offline-sales","version":"0.1.0"}}
        elif method=="ping":
            result={}
        elif not self.ready:
            return dict(reply,error={"code":-32002,"message":"Not initialized"})
        elif method=="tools/list":
            result={"tools":[{"name":name,"description":"Totals from an offline Manila sales export, in centavos",
                    "inputSchema":{"type":"object","properties":{},"additionalProperties":False},
                    "annotations":{"readOnlyHint":True}} for name in self.tools]}
        elif method=="tools/call":
            name=params.get("name") if isinstance(params,dict) else None
            if not isinstance(name,str) or name not in self.tools or params.get("arguments",{})!={}:
                return dict(reply,error={"code":-32602,"message":"Unknown tool or unexpected arguments"})
            totals={field:sum(row[field] for row in self.rows.values()) for field in self.tools[name]}
            result={"content":[{"type":"text","text":json.dumps(dict(days=len(self.rows),**totals))}]}
        else:
            return dict(reply,error={"code":-32601,"message":"Unknown method"})
        return dict(reply,result=result)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sales",type=Path)
    parser.add_argument("--card",type=Path,action="append",default=[])
    parser.add_argument("--trust",type=Path)
    parser.add_argument("--catalog",type=Path)
    parser.add_argument("--library",type=Path)
    parser.add_argument("--only",action="append",help="Expose only these tools, repeatable")
    parser.add_argument("--status",action="store_true",help="Show verified tools and read permissions without reporting totals")
    args=parser.parse_args()
    cards=[]
    if args.catalog or args.library:
        if not args.trust or not args.catalog or not args.library or args.card:
            parser.error("provide --library, --catalog and --trust without --card")
        from report_catalog import operate
        cards=operate(args.library,args.catalog,args.trust,"active")
    if args.card and not args.trust:
        parser.error("signed cards require a pinned public key")
    server=Server(load_sales(args.sales),cards+[extension(path,args.trust) for path in args.card])
    if args.only:
        if not set(args.only)<=set(server.tools):
            parser.error("selected tool is unavailable")
        server.tools={name:server.tools[name] for name in args.only}
    if args.status:
        print(json.dumps({"transport":"stdio","ready":True,"read_only":True,"tools":server.tools}))
        return
    while line:=sys.stdin.buffer.readline(65537):
        if len(line)>65536:
            return
        try:
            response=server.request(json.loads(line,parse_constant=reject_constant))
        except (ValueError,RecursionError):
            response={"jsonrpc":"2.0","id":None,"error":{"code":-32700,"message":"Parse error"}}
        if response is not None:
            print(json.dumps(response,allow_nan=False),flush=True)


if __name__=="__main__":
    main()
