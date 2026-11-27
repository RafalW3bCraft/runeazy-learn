## Overview

A region is a geographic deployment area containing availability zones. Spreading replicas across zones can reduce exposure to a single zone failure.

## How it works

- **Worked example:** The model places one replica in each of three zones and removes one zone. Two replicas remain, assuming routing and dependencies survive.
- **Operational tradeoffs:** Cross-zone placement can add traffic cost and latency. Regional failures require a separate recovery plan.
- **Calculation:** At baseline, zones is 3 and failed zones is 1. The result is 2.00 surviving replicas. Doubling zones gives 5.00; doubling failed zones gives 1.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is zones. The second quantity is failed zones.

## Try it

1. Press play at the defaults. With Zones = 3, Failed zones = 1, the surviving replicas reading is 2.
2. Double zones. The result becomes 5.00 surviving replicas.
3. Restore zones and double failed zones. The result becomes 1.00 surviving replicas.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


