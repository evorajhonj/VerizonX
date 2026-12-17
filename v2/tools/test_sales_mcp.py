"""Offline fixtures only, ephemeral signing material."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from sales_mcp import FIELDS,extension,load_sales

with tempfile.TemporaryDirectory() as temp:
    root=Path(temp)
    source=root/"week.csv"
    source.write_text(",".join(FIELDS)+"\n2026-12-15,500,50,100,350\n")
    card=root/"card.json"
    card.write_text('{"schema":1,"name":"vx_margin","measures":["net_cents"]}')
    for command in [["genpkey","-algorithm","Ed25519","-out","key"],
                    ["pkey","-in","key","-pubout","-out","trust"],
                    ["pkeyutl","-sign","-rawin","-inkey","key","-in","card.json","-out","card.sig"]]:
        subprocess.run(["openssl",*command],cwd=root,check=True)
    req=[{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}},
         {"jsonrpc":"2.0","method":"notifications/initialized"},
         {"jsonrpc":"2.0","id":2,"method":"tools/list"},
         {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"vx_margin"}},
         {"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"vx_week","arguments":{"path":"other"}}}]
    text=subprocess.check_output([sys.executable,"-B",str(Path(__file__).with_name("sales_mcp.py")),source,"--card",card,"--trust",root/"trust"],
        text=True,input="".join(json.dumps(row)+"\n" for row in req))
    replies=list(map(json.loads,text.splitlines()))
    assert len(replies)==4 and len(replies[1]["result"]["tools"])==2
    assert json.loads(replies[2]["result"]["content"][0]["text"])=={"days":1,"net_cents":350}
    assert replies[3]["error"]["code"]==-32602
    from report_catalog import operate
    library=root/"library"
    catalog=root/"catalog.json"
    def publish(gen,ver):
        content={"product":"VerizonX-report-v1","generation":gen,"cards":[{"version":ver,"title":"Margin","card":card.read_text(),"signature":(root/"card.sig").read_bytes().hex()}]}
        catalog.write_text(json.dumps(content))
        subprocess.run(["openssl","pkeyutl","-sign","-rawin","-inkey","key","-in","catalog.json","-out","catalog.sig"],cwd=root,check=True)
    def act(action):
        return operate(library,catalog,root/"trust",action,"vx_margin")
    publish(1,1)
    assert act("list")[0]["status"]=="available"
    assert act("install")[0]["status"]=="disabled"
    act("enable")
    assert act("active")[0]["name"]=="vx_margin"
    text=subprocess.check_output([sys.executable,"-B",str(Path(__file__).with_name("sales_mcp.py")),source,"--library",library,"--catalog",catalog,"--trust",root/"trust"],text=True,input="".join(json.dumps(row)+"\n" for row in req))
    assert len(json.loads(text.splitlines()[1])["result"]["tools"])==2
    publish(2,2)
    assert not act("active")
    assert act("update")[0]["status"]=="disabled"
    act("enable")
    act("disable")
    assert not act("active")
    def configure(fields):
        return operate(library,catalog,root/"trust","configure","vx_margin",measures=fields)
    for fields in ([],["gross_cents"],["net_cents","net_cents"]):
        try:
            configure(fields)
            raise AssertionError("accepted invalid field selection")
        except ValueError:
            pass
    listing=configure(["net_cents"])[0]
    assert listing["read_only"] and listing["compatible"] and listing["configured"]==["net_cents"]
    act("enable")
    cli=[sys.executable,"-B",str(Path(__file__).with_name("sales_mcp.py")),source,"--library",library,
         "--catalog",catalog,"--trust",root/"trust","--only","vx_margin"]
    info=json.loads(subprocess.check_output(cli+["--status"]))
    assert info["tools"]=={"vx_margin":["net_cents"]} and info["read_only"]
    body="".join(json.dumps(row)+"\n" for row in req[:4]+[{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"vx_week"}}])
    replies=list(map(json.loads,subprocess.check_output(cli,text=True,input=body).splitlines()))
    assert len(replies[1]["result"]["tools"])==1 and replies[-1]["error"]["code"]==-32602
    assert act("remove")[0]["configured"]==["net_cents"]
    assert not act("active")
    assert act("install")[0]["configured"]==["net_cents"]
    assert operate(library,catalog,root/"trust","remove","vx_margin",purge=True)[0]["configured"] is None
    assert not act("active")
    print("PASS report permissions, scope isolation, MCP status and retain/purge")
    publish(1,1)
    try:
        act("install")
        raise AssertionError("rollback accepted")
    except ValueError:
        pass
    publish(3,1)
    try:
        act("install")
        raise AssertionError("package downgrade accepted")
    except ValueError:
        pass
    catalog.write_text("{}")
    try:
        act("list")
        raise AssertionError("catalog tamper accepted")
    except ValueError:
        pass
    assert load_sales(source)["2026-12-15"]["net_cents"]==350
    print("PASS report catalog signature, activation, update, removal, downgrade and MCP")
    card.write_bytes(card.read_bytes()+b" ")
    try:
        extension(card,root/"trust")
        raise AssertionError("accepted tamper")
    except ValueError:
        pass
    source.write_text(",".join(FIELDS)+"\n2026-12-15,500,50,100,500\n")
    try:
        load_sales(source)
        raise AssertionError("invalid net revenue")
    except ValueError:
        pass
    print("PASS offline sales, signed card, rejected changed card and invalid revenue, no runtime path argument")
