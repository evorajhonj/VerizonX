import hashlib,json,sys,subprocess,tempfile
from pathlib import Path
seq,kernel,root,key,out=sys.argv[1:]
k=Path(kernel).read_bytes()
r=Path(root).read_bytes()
if not (61<int(seq)<2**64 and k[514:518]==b"HdrS" and r[:4]==b"hsqs" and 1024**2<=len(k)<=12*1024**2 and len(r)>=1024**2 and len(k)+len(r)+2112<=32*1024**2):
    raise ValueError("invalid Eee firmware payload")
def contents(name):
    return subprocess.check_output(["unsquashfs","-cat",root,name])
pub=subprocess.check_output(["openssl","pkey","-in",key,"-pubout","-outform","DER"])
if pub!=bytes.fromhex("302a300506032b6570032100")+contents("etc/vx-update.pub") or contents("etc/vx-ab").strip()!=seq.encode():
    raise ValueError("firmware key or sequence mismatch")
offset=512+int.from_bytes(k[526:528],"little")
version=k[offset:offset+100].split(b" ")[0].decode("ascii")
files=set(subprocess.check_output(["unsquashfs","-ls",root],text=True).splitlines())
for module in ["atl1e","ax88179_178a","cp210x","ch341","ftdi_sio","pl2303"]:
    if f"squashfs-root/lib/modules/{version}/{module}.ko" not in files:
        raise ValueError(f"missing {module} for {version}")
print("Matched kernel and drivers:",version)
meta=dict(product="VerizonX-eee-i686-ab1",schema=9,sequence=int(seq),kernel=len(k),root=len(r),sha256=hashlib.sha256(k+r).hexdigest())
raw=json.dumps(meta,separators=(",",":")).encode()+b"\n"
with tempfile.TemporaryDirectory() as tmp:
    header=Path(tmp)/"header"
    header.write_bytes(raw)
    sig=subprocess.check_output(["openssl","pkeyutl","-sign","-inkey",key,"-rawin","-in",header])
    if len(sig)!=64: raise ValueError("invalid signature")
    with Path(out).open("xb") as f:f.write(sig+raw+k+r)
