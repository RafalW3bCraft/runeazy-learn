## Overview

Availability zones separate infrastructure into failure domains. A zone may contain one or more data centres with independent supporting infrastructure.

## How it works

- **Worked example:** Three zones with one unavailable leave two functioning domains in the simplified model. Place replicas and their dependencies across those domains.
- **Operational tradeoffs:** Separate zones can still share regional dependencies. Validate provider topology and service-specific availability behavior.
- **Calculation:** At baseline, zones is 3 and failed zones is 1. The result is 2.00 remaining zones. Doubling zones gives 5.00; doubling failed zones gives 1.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is zones. The second quantity is failed zones.

## Try it

1. Press play at the defaults. With Zones = 3, Failed zones = 1, the remaining zones reading is 2.
2. Double zones. The result becomes 5.00 remaining zones.
3. Restore zones and double failed zones. The result becomes 1.00 remaining zones.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


