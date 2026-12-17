"""Read-only stdio transport for the VerizonX VM management service."""
import argparse
import http.client
import json
import os
import ssl
import sys

METHODS={"initialize","notifications/initialized","tools/list","tools/call","ping"}
TOOLS={"vx_daily","vx_health"}


def gateway(message,key,context=None,port=None):
    if port is None:
        if context is None or context.verify_mode!=ssl.CERT_REQUIRED or not context.check_hostname:
            raise ValueError("verified management TLS required")
        conn=http.client.HTTPSConnection("10.15.0.1",8788,context=context,timeout=8)
    else:
        conn=http.client.HTTPConnection("127.0.0.1",port,timeout=8)
    try:
        conn.request("POST","/api/v2/mcp",json.dumps(message).encode(),{
            "Content-Type":"application/json","X-VX2":"local","Authorization":"Bearer "+key})
        response=conn.getresponse()
        if response.status==202 and "id" not in message:
            return None
        if response.status!=200:
            raise ValueError("service unavailable")
        body=response.read(65537)
        if len(body)>65536:
            raise ValueError("response over limit")
        return json.loads(body)
    finally:
        conn.close()


def serve(source,output,send):
    state="start"
    for line in source:
        if len(line)>65536:
            raise ValueError("input over limit")
        ident=None
        try:
            obj=json.loads(line)
            if not isinstance(obj,dict) or obj.get("jsonrpc")!="2.0":
                raise ValueError()
            method=obj.get("method")
            if "id" not in obj:
                if method=="notifications/initialized" and state=="pending":
                    send(dict(jsonrpc="2.0",method=method))
                    state="ready"
                continue
            if type(obj["id"]) not in (int,str):
                raise ValueError()
            ident=obj["id"]
            if method not in METHODS or method=="notifications/initialized":
                raise ValueError()
            if method=="initialize" and state!="start":
                raise ValueError()
            if method.startswith("tools/") and state!="ready":
                raise ValueError()
            packet=dict(jsonrpc="2.0",id=ident,method=method)
            if method=="tools/call":
                params=obj.get("params")
                if not isinstance(params,dict) or params.get("name") not in TOOLS or params.get("arguments",{})!={}:
                    raise ValueError()
                packet["params"]=dict(name=params["name"],arguments={})
            reply=send(packet)
            if not isinstance(reply,dict) or reply.get("id")!=ident:
                raise ValueError()
            if method=="initialize" and "result" in reply:
                state="pending"
        except (ValueError,TypeError,OSError,http.client.HTTPException):
            reply=dict(jsonrpc="2.0",id=ident,error=dict(code=-32000,message="Request denied or service unavailable"))
        print(json.dumps(reply,allow_nan=False),file=output,flush=True)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ca",required=True,help="Verified management certificate PEM")
    options=parser.parse_args()
    key=os.environ.pop("VX_MCP_TOKEN","")
    if len(key)!=64 or any(c not in "0123456789abcdef" for c in key):
        parser.error("configure VX_MCP_TOKEN in the local client")
    context=ssl.create_default_context(cafile=options.ca)
    serve(iter(lambda:sys.stdin.buffer.readline(65537),b""),sys.stdout,
          lambda msg:gateway(msg,key,context))


if __name__=="__main__":
    main()
