## Overview

A serving system loads model state and schedules inference requests. Admission control, queueing and output streaming influence user experience.

## How it works

- **Worked example:** Four concurrent slots each taking eight milliseconds yield an ideal capacity of 500 requests per second.
- **Operational tradeoffs:** Real throughput depends on workload length, batching and device memory. Capacity near saturation can produce long queues.
- **Calculation:** At baseline, concurrent slots is 4 and service time ms is 8. The result is 500.00 requests per second. Doubling concurrent slots gives 1000.00; doubling service time ms gives 250.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is concurrent slots. The second quantity is service time ms.

## Try it

1. Press play at the defaults. With Concurrent slots = 4, Service time ms = 8, the requests per second reading is 500.
2. Double concurrent slots. The result becomes 1000.00 requests per second.
3. Restore concurrent slots and double service time ms. The result becomes 250.00 requests per second.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


