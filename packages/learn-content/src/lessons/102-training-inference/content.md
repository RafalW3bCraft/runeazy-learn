## Overview

Training updates model parameters using data and a loss function. Inference applies selected parameters to new inputs.

## How it works

- **Worked example:** The model sums a one-time training cost and accumulated inference work. Forty training units and eight serving units total 48.
- **Operational tradeoffs:** Serving many requests can dominate lifetime cost. Training throughput and response latency require different measurements.
- **Calculation:** At baseline, training work is 40 and inference work is 8. The result is 48.00 total work units. Doubling training work gives 88.00; doubling inference work gives 56.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is training work. The second quantity is inference work.

## Try it

1. Press play at the defaults. With Training work = 40, Inference work = 8, the total work units reading is 48.
2. Double training work. The result becomes 88.00 total work units.
3. Restore training work and double inference work. The result becomes 56.00 total work units.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


