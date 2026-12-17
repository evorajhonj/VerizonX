# Phase 3 · Serial and network lab

> The network example below records the original single-client milestone. For the current two-client harness see [Phase 4](phase-4.md).

This is a bench build, not a flashable router. Normal builds remain loopback-only. The live virtual-network test is deliberately excluded from the default build. No v1 databases or network scripts are used.

## Serial calibration

In the original Phase 3 build, the [reader](../apps/gateway/src/reader.rs) is off unless VX_BENCH_TTY names a dedicated Linux ttyUSB device, its stable symlink, or a test PTY. An admin status card shows connection state, completed bursts, the last pulse count and interruptions. A disconnect discards a partial burst; the adapter retries every two seconds. Calibration never calls the payment ledger. For the separate serial credit mode, see [Phase 5](phase-5.md).

The lab uses raw 300 baud, one candidate per nonempty read, more than 40 ms between accepted candidates and a 280 ms quiet gap. USB buffering can split or combine transitions. A successful PTY test proves software handling only. Do not attach an unverified signal or share a reader with an operating machine. See the existing [electrical and hardware acceptance notes](../../docs/coin-rxd.md). Keep the coin box out of public use until denomination tests and failure recovery are complete.

## Isolated network exercise

Requires Linux with unprivileged user/network namespaces, veth, nftables, tc TBF, iproute2, util-linux, curl and Python 3. Run as a regular user, not root, after the frontend build. In v2:

~~~bash
export CARGO_TARGET_DIR="$HOME/.cache/verizonx-v2-target"
cargo build --locked --features net-lab
python3 tools/net_lab.py "$CARGO_TARGET_DIR/debug/verizonx-gateway"
~~~

The script re-executes in a fresh user/network namespace and requires only loopback to be present. It creates two more namespaces, a temporary database and a pseudo-terminal. Never load tools/lab.nft into a normal host firewall. It has a default-drop forward policy intended only for the disposable topology.

~~~text
mock customer 192.0.2.2  -- vxlan0 --  gateway  -- vxwan0 --  198.51.100.2 test HTTP server
                              4 Mbit/s out          1 Mbit/s out
~~~

- Unpaid plain HTTP requests redirect to the test portal. HTTPS is never intercepted. Public routes exclude sign-in, admin status and the simulator. The management listener is loopback-only.
- The single lab client is pinned to a browser identity. A completed time purchase permits forwarding. Pause or expiry removes authorization. A three-second kernel timeout bounds stale access if the gateway stops refreshing the grant.
- The harness checks serial separation, captive redirect, absence of the operator status API on the LAN, pending versus settled credit, download pacing, pause, resume and timeout after shutdown. Both shapers are installed; upload throughput has not been benchmarked.
- The lab is intentionally single-client and IPv4 only. It uses static addresses and fixed per-interface limits, not DHCP, DNS or a per-client scheduler. The process calls nft inside the disposable namespace. This is not the planned production privilege boundary.

## Before field deployment

Implement a narrowly scoped network helper and a durable desired/applied access handshake. Billing currently starts on simulated settlement, not a verified router acknowledgement. Add WAN outage protection, reliable client identity, multi-user policies, DHCP/DNS and captive detection tests, DNS/IPv6 policy, fail-closed boot recovery and real appliance tests. Validate CPU and storage on the physical 32-bit profile. Only then consider live serial billing.