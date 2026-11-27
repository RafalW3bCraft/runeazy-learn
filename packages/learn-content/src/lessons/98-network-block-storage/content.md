## Overview

Network block storage presents a block device backed by remote storage systems. Writes cross a network and follow the service durability policy.

## How it works

- **Worked example:** The simplified write takes network time plus storage acknowledgment time. Four and eight milliseconds sum to twelve.
- **Operational tradeoffs:** Acknowledgment semantics determine what a successful write survives. Throughput also depends on request size, queue depth and device limits.
- **Calculation:** At baseline, network latency ms is 4 and storage latency ms is 8. The result is 12.00 write latency ms. Doubling network latency ms gives 16.00; doubling storage latency ms gives 20.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is network latency ms. The second quantity is storage latency ms.

## Try it

1. Press play at the defaults. With Network latency ms = 4, Storage latency ms = 8, the write latency ms reading is 12.
2. Double network latency ms. The result becomes 16.00 write latency ms.
3. Restore network latency ms and double storage latency ms. The result becomes 20.00 write latency ms.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


