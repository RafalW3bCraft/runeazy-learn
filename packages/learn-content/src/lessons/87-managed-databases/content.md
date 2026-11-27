## Overview

Managed databases delegate selected database operations to a service. Customers still choose schema, access policies, capacity and recovery settings.

## How it works

- **Worked example:** Recovery in this example takes a detection interval plus a promotion interval. A 60 second detection and 15 second promotion produce a 75 second recovery estimate.
- **Operational tradeoffs:** Replicas support availability while backups support recovery from deletion or corruption. Test restore procedures separately from failover.
- **Calculation:** At baseline, detection seconds is 60 and promotion seconds is 15. The result is 75.00 recovery seconds. Doubling detection seconds gives 135.00; doubling promotion seconds gives 90.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is detection seconds. The second quantity is promotion seconds.

## Try it

1. Press play at the defaults. With Detection seconds = 60, Promotion seconds = 15, the recovery seconds reading is 75.
2. Double detection seconds. The result becomes 135.00 recovery seconds.
3. Restore detection seconds and double promotion seconds. The result becomes 90.00 recovery seconds.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


