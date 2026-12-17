# Phase 4 · Network controls and service protection

**2.0.0-dev.4** has two modes. The normal 32-bit and 64-bit builds serve loopback HTTP only. The optional Linux lab actually serves DHCP and DNS, applies traffic limits and checks a virtual uplink. Neither mode configures a physical router.

## Operator view

- **Overview** shows gateway and session activity. **Reader** simulates coin bursts.
- **Network** shows service state and up to 100 customers, prioritizing those with time remaining. Search this list and open **Limits** to set independent download and upload ceilings (128–100000 kbit/s per direction; defaults 4000/1000).
- In loopback mode, open a customer page to create an identity. Saving limits persists the policy but does not shape host traffic. Use **Simulate outage** and **Restore test WAN** to exercise protection. The automatic lab rejects manual overrides.
- The owner API uses POST /api/v2/limits with client, version, down and up. A stale version conflicts rather than overwriting someone else's edit. [Migration 002](../db/migrations/002_network.sql) adds defaults for existing and new v2 customers. Saved settings and successful kernel application are distinct states.

## Isolated Linux integration

Build the admin bundle first as described in the [local guide](../README.md). Run as an ordinary user on a Linux system supporting unprivileged user and network namespaces, nftables and HTB. Dependencies include Python 3, iproute2, util-linux, nftables, curl, dnsmasq and BusyBox with udhcpc. On Ubuntu the lab also accepts dnsmasq-base and busybox-static packages unpacked under ~/.cache/verizonx-v2-lab. No system DHCP daemon is required.

~~~sh
export CARGO_TARGET_DIR="$HOME/.cache/verizonx-v2-target"
cargo build --locked --features net-lab
python3 tools/dhcp_lab.py
python3 tools/net_lab.py "$CARGO_TARGET_DIR/debug/verizonx-gateway"
~~~

Run the harness, not its individual firewall or DHCP files on the host.

~~~mermaid
flowchart LR
  A["Phone A · .2"] --> L["vxlan0 · 192.0.2.1"]
  B["Phone B · .3"] --> L
  L --> D["dnsmasq · DHCP and DNS"]
  L --> G["Gateway · session grants and HTB"]
  G --> W["Virtual origin · 198.51.100.2"]
  D -->|upstream.test| W
~~~

Two fixed MAC reservations receive ten-minute leases, gateway and DNS options. The local portal name is portal.vx.test (HTTP port 8080); origin.upstream.test exercises DNS forwarding. Customer commands bind a browser identity to a leased lab IP. The gateway checks the expected lease pairs and applies HTB on LAN egress by destination for downloads and uplink egress by source for uploads. This fixture is not a general identity system for roaming clients.

## Failure semantics

The supervisor checks TCP reachability of the virtual origin on port 80 and the local resolver on port 53 roughly twice per second. These checks do not prove public internet availability or successful DNS resolution. A failed probe, missing bound lease or failed policy application holds the whole lab, not just one customer.

At detection, the gateway checkpoints paid time, closes open reader reservations, preserves confirmed credit and blocks new purchases. Recovery requires two successful probe samples, valid bound leases and successful policy application. Held time does not count down. A customer's manual pause stays in effect. Short-lived kernel grants expire if the process stops refreshing them.

The full harness tests concurrent transfers in both directions, drops the virtual uplink, verifies balances and recovery, and checks grant expiry after process shutdown. Physical NICs, live ISP behavior, production DHCP pools and bootable firmware are not covered.
