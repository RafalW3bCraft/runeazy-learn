## Overview

A control plane manages configuration and lifecycle operations. A data plane handles established workload traffic using deployed state.

## How it works

- **Worked example:** Ten established instances continue serving during a four minute management outage in this model. Changing outage duration leaves that count at ten.
- **Operational tradeoffs:** Provisioning, scaling and repairs may stall even while existing traffic succeeds. Cached configuration has explicit freshness limits.
- **Calculation:** At baseline, established instances is 10 and management outage minutes is 4. The result is 10.00 serving instances. Doubling established instances gives 20.00; doubling management outage minutes gives 10.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is established instances. The second quantity is management outage minutes.

## Try it

1. Press play at the defaults. With Established instances = 10, Management outage minutes = 4, the serving instances reading is 10.
2. Double established instances. The result becomes 20.00 serving instances.
3. Restore established instances and double management outage minutes. The result becomes 10.00 serving instances.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


