"""Download and verify a signed v2 app release. Does not install or reboot."""
import argparse
import http.client
import json
import os
from pathlib import Path
import ssl
import tempfile
from urllib.parse import urlsplit

import release_index as index


def fetch(url, trust, channel, floor, dest, ca=None, progress=print):
    parsed=urlsplit(url)
    if (parsed.scheme!="https" or not parsed.hostname or parsed.username is not None
            or parsed.query or parsed.fragment or parsed.password is not None):
        raise ValueError("use a plain HTTPS mirror base URL")
    if channel not in index.CHANNELS or floor<0 or dest.exists():
        raise ValueError("check channel, floor and unused destination")
    ctx=ssl.create_default_context(cafile=ca)

    def download(name,out,limit,expected=None):
        conn=http.client.HTTPSConnection(parsed.hostname,parsed.port or 443,context=ctx,timeout=15)
        try:
            conn.request("GET",parsed.path.rstrip("/")+"/"+name)
            res=conn.getresponse()
            if res.status!=200 or res.getheader("Content-Encoding","identity")!="identity":
                raise ValueError("mirror response rejected")
            length=int(res.getheader("Content-Length","0"))
            if not 0<length<=limit or (expected is not None and length!=expected):
                raise ValueError("invalid package size")
            with out.open("xb") as f:
                while f.tell()<length:
                    block=res.read(min(262144,length-f.tell()))
                    if not block:
                        raise ValueError("incomplete download")
                    f.write(block)
                    progress(f"{name}: {f.tell()}/{length} bytes")
                f.flush()
                os.fsync(f.fileno())
        finally:
            conn.close()

    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        folder=Path(tmp)/"verified"
        folder.mkdir(mode=0o700)
        download("release.vxi",folder/"release.vxi",16384)
        raw=(folder/"release.vxi").read_bytes()
        meta,sig=Path(tmp)/"meta",Path(tmp)/"sig"
        meta.write_bytes(raw[64:])
        sig.write_bytes(raw[:64])
        index.verify_signature(meta,sig,trust)
        doc=json.loads(raw[64:])
        if (doc.get("product")!=index.PRODUCT or doc.get("channel")!=channel
                or type(doc.get("sequence")) is not int or doc["sequence"]<=floor):
            raise ValueError("incompatible, stale or wrong-channel release")
        for arch in index.ARCHES:
            name=arch+"-ui.vxu"
            package=doc["packages"][arch]
            if package.get("file")!=name or type(package.get("bytes")) is not int:
                raise ValueError("unexpected package metadata")
            download(name,folder/name,67108864,package["bytes"])
        validated=index.check(folder,trust,channel,floor)
        if dest.exists():
            raise FileExistsError(dest)
        folder.rename(dest)
        return validated


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("trust",type=Path)
    parser.add_argument("channel",choices=index.CHANNELS)
    parser.add_argument("floor",type=int)
    parser.add_argument("destination",type=Path)
    parser.add_argument("--ca",type=Path)
    args=parser.parse_args()
    result=fetch(args.url,args.trust,args.channel,args.floor,args.destination,args.ca)
    print(json.dumps(result,indent=2))
