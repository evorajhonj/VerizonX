"""Build fresh disposable EFI disks. No device or in-place operation."""
import argparse
import gzip
from pathlib import Path
import stat
import struct
from zlib import crc32

START=33280
ROOT=START*512
END=START+128*2048
TABLE=128*128

def require(ok):
    if not ok:
        raise ValueError("unexpected EFI layout or occupied overlay")

def header(source, current, other, last, table, crc):
    result=bytearray(source)
    struct.pack_into("<I",result,16,0)
    struct.pack_into("<QQQQ",result,24,current,other,34,last)
    struct.pack_into("<Q",result,72,table)
    struct.pack_into("<I",result,88,crc)
    struct.pack_into("<I",result,16,crc32(result[:92]))
    return result

def provision(source,destination,size):
    require(source.is_file() and stat.S_ISREG(source.lstat().st_mode))
    require(128<=size<=8192 and destination.suffix==".img")
    with gzip.open(source,"rb") as f:
        data=bytearray(f.read((END+65)*512))
    require(len(data) in ((END+63)*512,(END+33)*512))
    require(data[450]==238 and data[510:512]==b"\x55\xaa" and not any(data[462:510]))
    h=data[512:1024]
    entries=data[1024:1024+TABLE]
    require(h[:8]==b"EFI PART" and struct.unpack_from("<II",h,8)==(65536,92))
    require(struct.unpack_from("<QII",h,72)==(2,128,128))
    require(h==header(h,1,END+32,END-1,2,crc32(entries)))
    parts={i:struct.unpack_from("<QQ",entries,i*128+32) for i in range(128) if any(entries[i*128:(i+1)*128])}
    require(parts=={0:(512,33279),1:(START,END-1),127:(34,511)})
    require(data[ROOT:ROOT+4]==b"hsqs")
    used=struct.unpack_from("<Q",data,ROOT+40)[0]
    require(96<used<128*1048576 and data.count(0,ROOT+used,END*512)==END*512-ROOT-used)
    tail=data[END*512:]
    if len(tail)==63*512:
        # Builder emits primary-only metadata plus padding.
        require(not any(tail))
    else:
        require(tail==entries+header(h,END+32,1,END-1,END,crc32(entries)))
    end=START+size*2048
    struct.pack_into("<I",data,458,end+32)
    struct.pack_into("<Q",entries,128+40,end-1)
    data[1024:1024+TABLE]=entries
    data[512:1024]=header(h,1,end+32,end-1,2,crc32(entries))
    with destination.open("xb") as f:
        f.write(memoryview(data)[:END*512])
        f.seek(end*512)
        f.write(entries)
        f.write(header(h,end+32,1,end-1,end,crc32(entries)))

if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("source",type=Path)
    p.add_argument("destination",type=Path)
    p.add_argument("--size-mib",type=int,default=512)
    args=p.parse_args()
    provision(args.source,args.destination,args.size_mib)
