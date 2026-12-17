"""Offline catalog for signed, declarative VerizonX revenue tools only."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
from sales_mcp import bounded, extension


def signed_catalog(path, key):
    raw=bounded(path,65536)
    signature=bounded(path.with_suffix(".sig"),64)
    if len(signature)!=64:
        raise ValueError("bad catalog signature length")
    with tempfile.TemporaryDirectory() as tmp:
        root=Path(tmp)
        for name,content in (("catalog",raw),("sig",signature),("key",bounded(key,1024))):
            (root/name).write_bytes(content)
        result=subprocess.run(["openssl","pkeyutl","-verify","-pubin","-inkey","key","-rawin",
                               "-in","catalog","-sigfile","sig"],cwd=root,capture_output=True,timeout=5)
        if result.returncode:
            raise ValueError("untrusted catalog")
    doc=json.loads(raw)
    if not isinstance(doc,dict) or set(doc)!={"product","cards","generation"} or doc["product"]!="VerizonX-report-v1":
        raise ValueError("wrong product")
    if type(doc["generation"]) is not int or not 1<=doc["generation"]<2**63:
        raise ValueError("invalid generation")
    if not isinstance(doc["cards"],list) or len(doc["cards"])>32:
        raise ValueError("too many cards")
    cards={}
    for item in doc["cards"]:
        if set(item)!={"card","signature","version","title"}:
            raise ValueError("invalid listing")
        if type(item["version"]) is not int or not 1<=item["version"]<2**63:
            raise ValueError("invalid version")
        title=item["title"]
        if not isinstance(title,str) or not title.isprintable() or not 1<=len(title)<=80:
            raise ValueError("invalid title")
        data=item["card"].encode()
        sig=bytes.fromhex(item["signature"])
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"card.json"
            path.write_bytes(data)
            path.with_suffix(".sig").write_bytes(sig)
            card=extension(path,key)
        name=card["name"]
        if name=="vx_week" or name in cards:
            raise ValueError("duplicate or reserved tool")
        cards[name]=(card,item["version"],title,hashlib.sha256(data).hexdigest())
    return doc["generation"],hashlib.sha256(raw).hexdigest(),cards


def operate(folder, catalog, key, action, name=None, *, measures=None, purge=False):
    generation,digest,cards=signed_catalog(catalog,key)
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    db=folder/"vx-report-library.sqlite"
    if folder.is_symlink() or db.is_symlink():
        raise ValueError("unsafe library")
    conn=sqlite3.connect(db,timeout=3)
    try:
        conn.execute("PRAGMA trusted_schema=OFF")
        conn.execute("BEGIN IMMEDIATE")
        if conn.execute("PRAGMA application_id").fetchone()[0]!=1448628786:
            if conn.execute("SELECT 1 FROM sqlite_master").fetchone():
                raise ValueError("not a report library")
            conn.execute("PRAGMA application_id=1448628786")
            conn.execute("CREATE TABLE catalog(generation INTEGER,digest TEXT)")
            conn.execute("CREATE TABLE tools(name TEXT PRIMARY KEY,version INTEGER,digest TEXT,state TEXT)")
        conn.execute("CREATE TABLE IF NOT EXISTS permissions(name TEXT PRIMARY KEY,measures TEXT NOT NULL)")
        if purge and action!="remove" or measures is not None and action!="configure":
            raise ValueError("unexpected catalog option")
        prior=conn.execute("SELECT generation,digest FROM catalog").fetchone()
        if prior and (generation<prior[0] or (generation==prior[0] and digest!=prior[1])):
            raise ValueError("catalog rollback or replacement")
        conn.execute("DELETE FROM catalog")
        conn.execute("INSERT INTO catalog VALUES(?,?)",(generation,digest))
        records={n:(v,h,s) for n,v,h,s in conn.execute("SELECT * FROM tools")}
        if action in ("install","update"):
            if name not in cards:
                raise ValueError("not listed")
            _,version,_,checksum=cards[name]
            old=records.get(name)
            if old and (version<old[0] or (version==old[0] and checksum!=old[1])):
                raise ValueError("package rollback or substitution")
            installed=old is not None and old[2]!="removed"
            if (action=="update")!=installed:
                raise ValueError("use install for new cards and update for installed cards")
            state="disabled"
            conn.execute("INSERT OR REPLACE INTO tools VALUES(?,?,?,?)",(name,version,checksum,state))
        elif action=="configure":
            if name not in records or records[name][2]=="removed" or name not in cards or records[name][:2]!=(cards[name][1],cards[name][3]):
                raise ValueError("matching installed card required")
            if not measures or len(set(measures))!=len(measures) or not set(measures)<=set(cards[name][0]["measures"]):
                raise ValueError("choose a nonempty subset of signed measures")
            conn.execute("INSERT OR REPLACE INTO permissions VALUES(?,?)",(name,json.dumps(sorted(measures))))
            conn.execute("UPDATE tools SET state='disabled' WHERE name=?",(name,))
        elif action in ("enable","disable","remove"):
            if name not in records or records[name][2]=="removed":
                raise ValueError("not installed")
            if action=="enable" and (name not in cards or records[name][:2]!=(cards[name][1],cards[name][3])):
                raise ValueError("no matching signed entry")
            if purge:
                conn.execute("DELETE FROM permissions WHERE name=?",(name,))
            conn.execute("UPDATE tools SET state=? WHERE name=?",(action+"d",name))
        elif action not in ("list","active"):
            raise ValueError("unknown operation")
        rows={n:(v,h,s) for n,v,h,s in conn.execute("SELECT * FROM tools")}
        configured={n:json.loads(raw) for n,raw in conn.execute("SELECT name,measures FROM permissions")}
        active=[]
        listing=[]
        for n in sorted(set(cards)|set(rows)):
            entry=cards.get(n)
            version,checksum,state=rows.get(n,(0,"","removed"))
            if not entry:
                if state!="removed":
                    listing.append({"name":n,"status":"unlisted","installed":version})
                continue
            card,release,title,h=entry
            if state!="removed" and (version,checksum)!=(release,h):
                state="update required"
            allowed=configured.get(n,card["measures"])
            if not allowed or not set(allowed)<=set(card["measures"]):
                if action=="enable" and n==name:
                    raise ValueError("review changed permissions before enabling")
                if state not in ("removed","update required"):
                    state="review required"
            if state=="enabled":
                active.append(dict(card,measures=allowed))
            listing.append({"name":n,"title":title,"version":release,"status":state if state!="removed" else "available",
                            "installed":version if state!="removed" else None,"measures":card["measures"],
                            "schema":card["schema"],"sha256":h,"configured":configured.get(n),
                            "read_only":True,"compatible":card["schema"]==1})
        conn.commit()
        return active if action=="active" else listing
    finally:
        conn.close()


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("library",type=Path)
    parser.add_argument("catalog",type=Path)
    parser.add_argument("trust",type=Path)
    parser.add_argument("action",choices=["list","install","update","enable","disable","remove","configure"])
    parser.add_argument("name",nargs="?")
    parser.add_argument("--measure",action="append",help="Allowed signed field; repeat for each field")
    parser.add_argument("--purge",action="store_true",help="Remove saved field selection on uninstall; keep version floor")
    args=parser.parse_args()
    print(json.dumps(operate(args.library,args.catalog,args.trust,args.action,args.name,measures=args.measure,purge=args.purge),indent=2))
