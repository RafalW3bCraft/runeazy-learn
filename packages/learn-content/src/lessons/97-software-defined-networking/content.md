## Overview

Software-defined networking separates policy and control from packet forwarding. Overlays can provide tenant networks over shared physical infrastructure.

## How it works

- **Worked example:** Encapsulation consumes part of a packet budget. An outer packet limit of 1500 bytes with 50 bytes of overhead leaves 1450 bytes for the inner packet.
- **Operational tradeoffs:** Incorrect MTU configuration can cause fragmentation or dropped traffic. Tenant isolation requires correct forwarding and access policy.
- **Calculation:** At baseline, outer mtu bytes is 1500 and encapsulation bytes is 50. The result is 1450.00 payload bytes. Doubling outer mtu bytes gives 2950.00; doubling encapsulation bytes gives 1400.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is outer mtu bytes. The second quantity is encapsulation bytes.

## Try it

1. Press play at the defaults. With Outer MTU bytes = 1500, Encapsulation bytes = 50, the payload bytes reading is 1450.
2. Double outer mtu bytes. The result becomes 2950.00 payload bytes.
3. Restore outer mtu bytes and double encapsulation bytes. The result becomes 1400.00 payload bytes.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


