## Overview

Batching combines requests to amortize execution overhead. Continuous batching updates the active set as sequences finish and new requests enter.

## How it works

- **Worked example:** The toy batch has a fixed eight millisecond cost plus one millisecond per item. Four items take twelve milliseconds, giving about 333.33 items per second.
- **Operational tradeoffs:** Waiting to form batches adds latency. Variable sequence lengths and memory limits determine which requests can share execution.
- **Calculation:** At baseline, batch items is 4 and fixed overhead ms is 8. The result is 333.33 items per second. Doubling batch items gives 500.00; doubling fixed overhead ms gives 200.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is batch items. The second quantity is fixed overhead ms.

## Try it

1. Press play at the defaults. With Batch items = 4, Fixed overhead ms = 8, the items per second reading is 333.33.
2. Double batch items. The result becomes 500.00 items per second.
3. Restore batch items and double fixed overhead ms. The result becomes 200.00 items per second.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


