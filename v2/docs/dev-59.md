# dev.59 · Network and station VM implementations

This revision adds owner controls in **Network** and **Stations**. There are three different test boundaries: the Rust gateway, isolated network runners and a simulated station runtime. The nine scenario groups are not nine physical appliance certifications. No release image is published here.

## Network execution

Network → Network lab saves a versioned profile through the owner controls API. A stale write fails rather than replacing another operator's edit. The file is `.verizonx-v2-lab/fabric.json` under the VM data root. It does not contain passwords. Saving does not reconfigure the management link or modify the host's network.

| Group | Implementation | Evidence and limits |
| --- | --- | --- |
| N-04 | The Linux runner creates an extra virtual LAN port on a shared bridge when selected. | Two isolated clients traversed the bridge to separate routed origins. This is not a physical adapter hotplug test. |
| N-06 | Render a bounded country/channel/SSID policy for hostapd or wpa_supplicant. | Two simulated mac80211_hwsim radios in a diskless x86_64 Ubuntu guest, separate namespaces, hidden SSID, PH channel 6. WPA2 and WPA3 each associated and transferred the same reader heartbeat bytes. Ephemeral lab credentials only. |
| N-13 | Optional pre-routing IPv4 TTL heuristic, DNS sinkhole and masquerading. | Normal versus decremented TTL, ads.vx.test sinkhole and source addresses with NAT enabled/disabled. A TTL heuristic cannot identify all tethering. This is a test domain, not a maintained public blocklist. |
| N-14 | Private primary/backup targets, TCP health sample, per-path routing tables, nftables marks and default-deny forwarding. | TCP web traffic followed primary and UDP 3074 followed backup. Alternate web preference, primary loss, both paths down and primary recovery checked. No real ISP traffic or long-running supervision. |
| Y-11 | Owner-only bounded probe. Fixed destinations, one concurrent transfer, three TCP connection samples, validated 1 MiB HTTP response. | Both demo origins, denied guest, unavailable target and invalid selector. TCP median and download Mbps, not ICMP, upload speed or a public benchmark. |

The fabric runner is a development target, **not a boot-time multi-WAN service** in the appliance image. It creates namespaces with no physical adapters and tears them down on exit. From an unprivileged WSL2 VM user use `python3 -B tools/fabric_lab.py PATH_TO_FABRIC_JSON --profile` for a short run of the selected policy. The separate `--qualify` mode expects the two-WAN, two-LAN regression settings in `tools/expansion_smoke.py`. An unavailable uplink is excluded on each sample; the test changes virtual link states deliberately. The captive gateway's single paid forwarding path is unchanged.

The radio runner requires Ubuntu package metadata, QEMU and SeaBIOS. `python3 -B tools/radio_bundle.py PATH_TO_FABRIC_JSON` downloads guest files into a temporary directory, builds an initramfs, and starts QEMU with no NIC. The runner exercises both encryption modes, and both sides of the wireless link, using the supplied radio-enabled profile. The test kernel was 6.8.0-155-generic. The AP exchanges a telemetry fixture, not a paid session or a physical radio firmware image.

## Reader execution

Pair a satellite using the existing owner approval flow before configuring its reader. The gateway persists a per-station revision and rejects unsupported settings. An open payment blocks profile edits and update staging. Customers never receive reader tokens through these controls.

| Group | Implementation | Evidence and limits |
| --- | --- | --- |
| P-08 | Virtual GPIO or serial events, rising/falling edge, idle bias, relay polarity, enable delay, LED and quick rejection. | Contact bounce, alternate polarity, missing heartbeat, pending event and disabled outputs. No physical pins driven. |
| P-09 | A separate note-enable switch, debounce interval and three distinct pulse counts mapped to station price channels. | A two-pulse note with bounce gave the second tier; a coin gave the first. The temporary ledger recorded ₱6 total across two readers, including restart/replay. This is WiFi credit, not a separate currency or cash-out flow. |
| M-03 | ESP32 LAN/WiFi and VX-USB wired serial profiles, board/transport checks on heartbeat, durable event outbox. | Approved tokens and wrong board rejection, reconnect, duplicate delivery, plus a separate simulated wireless heartbeat transfer. The gateway API and radio tests are separate, not an end-to-end physical ESP32 test. |
| M-10 | Single or atomic batch staging, SHA-256 pin, station-side Ed25519 verification, target/board/sequence checks, inactive slot and atomic activation. | Two readers accepted sequence 1; one advanced to sequence 2. Wrong signer data, changed digest, wrong board, replay, busy and mixed invalid batch rejected. This is an update to the VM reader instruction program, not a native ESP32 binary or physical flash writer. |

The station reference implementation is `tools/station_agent.py`. Its `package` command takes an Ed25519 private key, board, sequence and output directory. Packages are content-addressed. Stage the printed digest and sequence in Stations. The `sync` command takes a paired VX_READER_TOKEN from the environment and separate CA, public key, station ID, link, board and state directory arguments. It expects management TLS and a separately provisioned HTTPS mirror on the station VM's loopback port 9443, trusted by the supplied CA. No reader credential is sent to the mirror. The automated run used a temporary HTTP loopback mirror with signed payloads, not a deployment TLS mirror. Signal traces are supplied by the VM harness, not by a hardware daemon.

## Evidence

- dev.59: 111 Rust tests on i686 and 111 on x86_64, no failures or ignored cases. Both ran in disconnected guests with cached base images. The 22 conventional release probes also passed.

- `tools/expansion_smoke.py GATEWAY --fabric` runs with disposable databases, local keys, private HTTP peers and unprivileged network namespaces. Both musl targets passed the profile, diagnostic, credit, replay, update and network tests.
- `tools/radio_vm.py` exercises the guest radios. The guest has no host network card, shared writable disk, passthrough or external AP.
- `tools/ui_audit.cjs` uses intercepted responses, not a deployed appliance. It checks 320, 360, 768 and 1280 px layouts.
- Test artifacts are local to `artifacts/dev.59`. A VM-tested matrix row refers to its scoped test. It does not certify a production image, hardware, continuous operation or release readiness. No endurance test was run.
