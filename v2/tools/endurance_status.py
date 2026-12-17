"""Read-only v2 soak evidence. Ignore earlier retries, never infer success from uptime."""
from datetime import datetime
from pathlib import Path
import argparse
import json
import re


def assess(log):
    block=re.split(r"^START ",log,flags=re.MULTILINE)[-1]
    rows=re.findall(r"^HEARTBEAT (\d+) (\d+) (\S+)",block,re.MULTILINE)
    last=None
    faults=[]
    contiguous=True
    for count,elapsed,stamp in rows:
        current=(int(count),int(elapsed),datetime.strptime(stamp,"%Y-%m-%dT%H:%M:%SZ"))
        if last:
            if current[0]!=(60 if last[0]==1 else last[0]+60):
                contiguous=False
            seconds=(current[2]-last[2]).total_seconds()
            diff=current[1]-last[1]
            if current[0]<=last[0] or diff<=0 or seconds<=0 or abs(seconds-diff)>60:
                faults.append(dict(previous=last[0],current=current[0],wall_seconds=int(seconds),elapsed_seconds=diff))
        last=current
    finished=re.search(r"^PASS: stability (\d+) paired probes (\d+) seconds",block,re.MULTILINE)
    exit_code=re.search(r"^EXIT (\d+)",block,re.MULTILINE)
    if faults:
        status="discontinuous"
    elif exit_code:
        complete=(last and finished and contiguous and rows[0][0]=="1" and int(rows[0][1])<=60
                  and 0<=int(finished[1])-last[0]<60 and 0<=int(finished[2])-last[1]<=3600
                  and int(finished[2])>=86400 and int(finished[1])>=1440
                  and "PASS: x86_64 reboot complete" in block and "BEGIN soak 86400 seconds" in block)
        status="passed" if exit_code[1]=="0" and complete else "not passed"
    else:
        status="incomplete"
    return dict(status=status,last_pair=last[0] if last else 0,
                elapsed_seconds=last[1] if last else 0,
                last_utc=rows[-1][-1] if rows else None,clock_gaps=faults,
                exit_code=int(exit_code[1]) if exit_code else None)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("log",type=Path)
    report=assess(parser.parse_args().log.read_text(encoding="utf8"))
    print(json.dumps(report,indent=2))
    raise SystemExit(0 if report["status"]=="passed" else 1)
