"""One-shot SNTP from a local VM relay. Only adjusts the maintenance calendar."""
import socket
import struct
import time


def encode(seconds):
    return struct.pack("!Q",int((seconds+2208988800)*2**32) % 2**64)


def decode(field, now):
    value=struct.unpack("!Q",field)[0]/2**32-2208988800
    return value+round((now-value)/2**32)*2**32


def sample(port=123):
    with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
        sock.settimeout(2)
        sock.connect(("127.0.0.1",port))
        start=time.time()
        stamp=encode(start)
        sock.send(bytes([0x23])+bytes(39)+stamp)
        data=sock.recv(49)
        end=time.time()
    if (len(data)!=48 or data[0]>>6==3 or data[0]&63 not in (28,36)
            or not 1<=data[1]<=15 or data[24:32]!=stamp
            or not any(data[32:40]) or not any(data[40:48])):
        raise ValueError("invalid time reply")
    received=decode(data[32:40],start)
    sent=decode(data[40:48],start)
    delay=end-start-(sent-received)
    correction=((received-start)+(sent-end))/2
    if sent<received or not -.001<=delay<=1 or abs(correction)>3600:
        raise ValueError("unreliable clock correction")
    return round((end+correction)*1000)


def sync(admin,port=123):
    plan=admin.call("status")["calendar"]
    if plan["task"]=="reboot":
        raise ValueError("disable reboot schedule before time changes")
    request={key:plan[key] for key in ("days","minute","version","task","outage")}
    return admin.call("calendar",dict(request,clock=sample(port),confirm=""))
