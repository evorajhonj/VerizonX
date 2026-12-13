# VerizonX · Coin input over RXD

**Target:** Linux x86 (386, amd64) · Allan 1239 · 5-pin CP2102 USB-to-UART

**Status:** Software implemented. Direct electrical compatibility of the pictured adapter and acceptor is unverified.

## Electrical contract

Direct RXD requires an active-low, open-collector COIN output that floats when idle and has no internal pull-up. The CP2102 board must expose a regulated 3.3 V pin and a compatible RXD input. The model name, wire colors and NO switch position do not establish these properties.

**Unknown or driven-high output:** no direct connection. A 10 kΩ pull-up does not limit an externally driven 12 V signal to 3.3 V. Use a signal interface rated for the measured output instead. See [Silicon Labs CP2102/9 electrical specifications, tables 2–3](https://www.silabs.com/documents/public/data-sheets/CP2102-9.pdf#page=6).

### Direct topology · conditional

```mermaid
flowchart LR
    P["12 V supply +"] --- V["Allan · supply +"]
    N["Supply −"] --- G["Allan · GND"]
    G --- U["CP2102 · GND"]
    C["Allan · COIN (open collector)"] --- S((Signal))
    B["CP2102 · 3V3"] --- R["10 kΩ · ¼ W"]
    R --- S
    S --- RX["CP2102 · RXD"]
```

| Net | Contract |
| --- | --- |
| Power | Acceptor on its rated 12 V supply; adapter powered by host USB |
| Reference | Common ground; no galvanic isolation |
| Signal | Idle near 3.3 V; asserted near ground; no external drive when the adapter is unpowered |
| Unused | CP2102 TXD and +5V unconnected |

Pin names are logical, not positional. The diagram does not establish the header order.

## Reader semantics

[Configuration](../internal/config/config.go) · [Reader and credit logic](../internal/services/coin_rxd.go)

| Parameter | Implementation |
| --- | --- |
| Endpoint | `SERIAL_PORT`, default `/dev/ttyUSB0` |
| UART | 300 baud, 16-byte read buffer, 50 ms read timeout |
| Sample | One candidate per nonempty read, regardless of byte count or content |
| Ownership | Active MAC only, from slot start inclusive to expiry exclusive |
| Debounce | More than 40 ms since the last accepted sample |
| Batch boundary | At least 280 ms since the last accepted sample; disconnect also attempts a flush |
| Pricing | Exact pulse-count rate, otherwise the one-pulse rate multiplied by count if available |
| Retry | 5 s after open or timeout configuration failure; 2 s after read failure |

RXD is a UART input, not a hardware edge counter. USB buffering can merge pulses into one read or split a long pulse across reads. A connected reader confirms an open serial port, not accurate coin detection.

## Acceptance criteria

- Electrical evidence: exact board documentation or bench characterization confirms output type and voltage. A scope capture with the adapter disconnected and an equivalent test load covers idle, startup and coin pulses. An idle multimeter reading alone is insufficient.
- Accounting: each supported denomination produces the configured pulse count, amount and minutes for the slot owner. Back-to-back coins do not merge into an unintended rate.
- Faults: idle noise, USB reconnect and an expired slot produce no spurious credit. Pending credit is not duplicated after a disconnect.
- Regression coverage: [coin and slot tests](../audit_test.go). Software tests do not qualify the physical waveform.
