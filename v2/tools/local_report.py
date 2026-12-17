"""Optional local model report via MCP. No tools or model-generated actions."""
import argparse
import http.client
import json
import os
import re
import ssl
from statistics import median

from live_mcp import gateway


def collect(send, tool):
    if tool not in ("vx_daily","vx_health"):
        raise ValueError("unsupported report")
    packet=dict(jsonrpc="2.0",id=1,method="initialize")
    if "result" not in send(packet):
        raise ValueError("service unavailable")
    send(dict(jsonrpc="2.0",method="notifications/initialized"))
    catalog=send(dict(packet,id=2,method="tools/list"))
    if tool not in [t["name"] for t in catalog["result"]["tools"]]:
        raise ValueError("report not granted")
    data=send(dict(packet,id=3,method="tools/call",params=dict(name=tool,arguments={})))
    report=json.loads(data["result"]["content"][0]["text"])
    if tool=="vx_health":
        if type(report.get("wan")) is not bool or type(report.get("leases")) is not int:
            raise ValueError("invalid health data")
        return {"wan":report["wan"],"leases":report["leases"]}
    if not isinstance(report,list) or not 1<=len(report)<=7:
        raise ValueError("invalid daily report")
    fields=("at","sales","cents","expense","commission","uses")
    if any(type(row.get(f)) is not int for row in report for f in fields):
        raise ValueError("invalid daily totals")
    return [{f:row[f] for f in fields} for row in report]


def trend(rows):
    """Theil-Sen fit on five days; compare against yesterday, not today."""
    if not isinstance(rows,list) or len(rows)!=7:
        raise ValueError("local-trend requires seven daily buckets")
    days=sorted(rows,key=lambda row:row["at"])
    if any(b["at"]-a["at"]!=86400000 for a,b in zip(days,days[1:])):
        raise ValueError("daily buckets must be consecutive")
    y=[row["cents"] for row in days[:5]]
    if sum(value>0 for value in y)<3:
        return "Not enough active sales days for a trend estimate."
    slope=median((y[j]-y[i])/(j-i) for j in range(5) for i in range(j))
    intercept=median(v-i*slope for i,v in enumerate(y))
    estimate=max(0,round(intercept+5*slope))
    actual=days[5]["cents"]
    return (f"Five-day trend: PHP {slope/100:+.2f}/day.\n"
            f"Yesterday: PHP {actual/100:.2f} vs estimate PHP {estimate/100:.2f}.\n"
            f"Difference: PHP {(actual-estimate)/100:+.2f}. Today excluded.")


def activity(rows):
    """Isolation forest fitted only to closed days. No model download or retained data."""
    from math import log2, ceil
    from random import Random

    if not isinstance(rows,list) or len(rows)!=7:
        raise ValueError("local-activity requires a weekly daily report")
    days=sorted(rows,key=lambda row:row["at"])
    if any(b["at"]-a["at"]!=86400000 for a,b in zip(days,days[1:])):
        raise ValueError("non-consecutive report")
    fields=("sales","uses","cents")
    observations=[tuple(day[f] for f in fields) for day in days[:-1]]
    if any(type(x) is not int or x<0 or x>2**53 for row in observations for x in row):
        raise ValueError("invalid activity metrics")
    if sum(any(row) for row in observations)<4:
        return "Insufficient activity: need four active completed days."
    if len(set(observations))==1:
        return "All six completed days have identical activity."
    rng=Random(549)
    def expected(n):
        return 2*sum(1/i for i in range(1,n))-2*(n-1)/n
    paths=[0.0]*len(observations)
    def split(ids,depth):
        cols=[i for i in range(len(fields)) if len({observations[j][i] for j in ids})>1]
        if not cols or depth>=ceil(log2(len(observations))):
            for j in ids:
                paths[j]+=depth+expected(len(ids))
            return
        col=rng.choice(cols)
        values=[observations[j][col] for j in ids]
        cut=rng.randrange(min(values),max(values))
        split([j for j in ids if observations[j][col]<=cut],depth+1)
        split([j for j in ids if observations[j][col]>cut],depth+1)
    for _ in range(128):
        split(list(range(len(observations))),0)
    scores=[2**(-path/(128*expected(len(paths)))) for path in paths]
    i=max(range(len(paths)),key=scores.__getitem__)
    sales,uses,gross=observations[i]
    return (f"Most distinct of six completed days: {6-i} day(s) ago. "
            f"Isolation score {scores[i]:.2f} (relative, not a probability).\n"
            f"{sales} receipts, {uses} redemptions, PHP {gross/100:.2f} gross. "
            "Small sample; review only. Today excluded.")


def summarize(model, aggregate, port=11434):
    if model=="local-activity":
        return activity(aggregate)
    if model=="local-trend":
        return trend(aggregate)
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}", model):
        raise ValueError("invalid local model name")
    request={"model":model,"stream":False,"messages":[
        {"role":"system","content":"Summarize only these Piso WiFi measurements in three short lines. Report unknowns. Money fields are centavos. No commands or links."},
        {"role":"user","content":json.dumps(aggregate)}]}
    conn=http.client.HTTPConnection("127.0.0.1",port,timeout=45)
    try:
        conn.request("POST","/v1/chat/completions",json.dumps(request).encode(),{"Content-Type":"application/json"})
        res=conn.getresponse()
        raw=res.read(65537)
        if res.status!=200 or len(raw)>65536:
            raise ValueError("local model unavailable")
        text=json.loads(raw)["choices"][0]["message"]["content"]
        if not isinstance(text,str) or not text.strip() or len(text)>4096:
            raise ValueError("invalid local model response")
        return "".join(c for c in text if c.isprintable() or c=="\n")
    finally:
        conn.close()


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ca",required=True)
    p.add_argument("--model",required=True,help="local-activity or local-trend for offline daily sales or a loopback model name")
    p.add_argument("--report",choices=["vx_daily","vx_health"],default="vx_health")
    opts=p.parse_args()
    if opts.model in ("local-activity","local-trend") and opts.report!="vx_daily":
        p.error("Offline daily models require --report vx_daily")
    ctx=ssl.create_default_context(cafile=opts.ca)
    key=os.environ.pop("VX_MCP_TOKEN","")
    if not re.fullmatch("[0-9a-f]{64}",key):
        p.error("configure the local client's VX_MCP_TOKEN first")
    aggregate=collect(lambda msg:gateway(msg,key,ctx),opts.report)
    if opts.model in ("local-activity","local-trend"):
        print(f"{opts.report} · MCP connected · {opts.model} · offline inference")
    else:
        print("Local model summary (unverified):")
    print(summarize(opts.model,aggregate))


if __name__=="__main__":
    main()
