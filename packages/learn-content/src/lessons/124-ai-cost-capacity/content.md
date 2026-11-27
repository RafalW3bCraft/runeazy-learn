## Overview

AI capacity planning connects arrival rate, per-replica throughput and latency goals. Device memory and workload mix constrain usable capacity.

## How it works

- **Worked example:** Forty requests per second at eight requests per second per replica require five replicas at ideal full utilization.
- **Operational tradeoffs:** Production plans need headroom for bursts and failures. Prices and measured throughput vary by hardware, model and request lengths.
- **Calculation:** At baseline, requests per second is 40 and replica requests per second is 8. The result is 5.00 replicas required. Doubling requests per second gives 10.00; doubling replica requests per second gives 3.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is requests per second. The second quantity is replica requests per second.

## Try it

1. Press play at the defaults. With Requests per second = 40, Replica requests per second = 8, the replicas required reading is 5.
2. Double requests per second. The result becomes 10.00 replicas required.
3. Restore requests per second and double replica requests per second. The result becomes 3.00 replicas required.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


