## Overview

A hypervisor isolates virtual machines and mediates access to physical resources. Hardware virtualization and host scheduling enable several guests to share a server.

## How it works

- **Worked example:** The memory budget subtracts guest reservations from host capacity. Forty GiB of capacity with eight reserved leaves 32 GiB before host overhead.
- **Operational tradeoffs:** CPU overcommit and memory overcommit have different failure behavior. Isolation also depends on device access and patching.
- **Calculation:** At baseline, host memory gib is 40 and reserved memory gib is 8. The result is 32.00 remaining GiB. Doubling host memory gib gives 72.00; doubling reserved memory gib gives 24.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is host memory gib. The second quantity is reserved memory gib.

## Try it

1. Press play at the defaults. With Host memory GiB = 40, Reserved memory GiB = 8, the remaining GiB reading is 32.
2. Double host memory gib. The result becomes 72.00 remaining GiB.
3. Restore host memory gib and double reserved memory gib. The result becomes 24.00 remaining GiB.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


