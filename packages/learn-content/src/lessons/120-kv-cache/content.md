## Overview

Autoregressive attention can reuse stored key and value vectors for preceding tokens. Cache size grows with sequence length and active requests.

## How it works

- **Worked example:** The example stores two arrays per token using eight KiB each. Forty tokens therefore consume 640 KiB across keys and values.
- **Operational tradeoffs:** Actual size depends on layer count, head configuration, precision and sharing. Eviction or insufficient cache capacity can reduce serving throughput.
- **Calculation:** At baseline, context tokens is 40 and kib per key or value is 8. The result is 640.00 cache KiB. Doubling context tokens gives 1280.00; doubling kib per key or value gives 1280.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is context tokens. The second quantity is kib per key or value.

## Try it

1. Press play at the defaults. With Context tokens = 40, KiB per key or value = 8, the cache KiB reading is 640.
2. Double context tokens. The result becomes 1280.00 cache KiB.
3. Restore context tokens and double kib per key or value. The result becomes 1280.00 cache KiB.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


