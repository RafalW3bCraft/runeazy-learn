## Overview

GPUs need both arithmetic throughput and fast movement of parameters and activations. A bandwidth bound relates bytes moved to transfer capacity.

## How it works

- **Worked example:** Forty GiB transferred at eight GiB per second takes five seconds, or 5000 milliseconds, under an ideal sustained bandwidth assumption.
- **Operational tradeoffs:** Real kernels can overlap work and transfers. Cache reuse and arithmetic intensity determine whether bandwidth limits runtime.
- **Calculation:** At baseline, transfer gib is 40 and bandwidth gib per second is 8. The result is 5000.00 transfer ms. Doubling transfer gib gives 10000.00; doubling bandwidth gib per second gives 2500.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is transfer gib. The second quantity is bandwidth gib per second.

## Try it

1. Press play at the defaults. With Transfer GiB = 40, Bandwidth GiB per second = 8, the transfer ms reading is 5000.
2. Double transfer gib. The result becomes 10000.00 transfer ms.
3. Restore transfer gib and double bandwidth gib per second. The result becomes 2500.00 transfer ms.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


