"""Private socket-pair fabric test peers, inside the test-only network namespace."""
import os
import socket
import sys
import selectors
import time
if os.readlink("/proc/self/ns/net")==os.environ["VX_BEFORE_net"] or os.getuid()!=0:
    raise SystemExit("not isolated")
if sys.argv[1]=="client":
    game=int(sys.argv[2])
    with socket.socket(type=socket.SOCK_DGRAM if game else socket.SOCK_STREAM) as sock:
        sock.settimeout(.9)
        sock.setsockopt(socket.IPPROTO_IP,socket.IP_TTL,int(sys.argv[3]))
        try:
            sock.connect(("192.0.2.90",3074 if game else 80))
            sock.sendall(b"test")
            print(sock.recv(64).decode())
        except OSError:
            print("blocked")
    sys.exit()
sel=selectors.DefaultSelector()
for port,kind in [(80,socket.SOCK_STREAM),(3074,socket.SOCK_DGRAM)]:
    sock=socket.socket(type=kind)
    sock.bind(("0.0.0.0" if port==80 else "192.0.2.90",port))
    if port==80:
        sock.listen()
    sel.register(sock,selectors.EVENT_READ,port)
deadline=time.monotonic()+90
while time.monotonic()<deadline:
    for event,_ in sel.select(1):
        sock=event.fileobj
        if event.data==80:
            conn,addr=sock.accept()
            with conn:
                conn.settimeout(.5)
                if conn.recv(10):
                    conn.sendall((sys.argv[1]+":"+addr[0]).encode())
        else:
            _,addr=sock.recvfrom(64)
            sock.sendto((sys.argv[1]+":"+addr[0]).encode(),addr)
