## Overview

Cloud computing exposes pooled compute, storage and networks through service APIs. Provisioned resources have a location, an owner and a usage meter.

## How it works

- **Worked example:** Four instances running eight hours consume 32 instance-hours. Stopping idle resources reduces compute usage while retained disks can continue accumulating charges.
- **Operational tradeoffs:** Elastic capacity still requires quotas, deployment automation and a plan for failure.
- **Calculation:** At baseline, instances is 4 and hours is 8. The result is 32.00 instance-hours. Doubling instances gives 64.00; doubling hours gives 64.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is instances. The second quantity is hours.

## Try it

1. Press play at the defaults. With Instances = 4, Hours = 8, the instance-hours reading is 32.
2. Double instances. The result becomes 64.00 instance-hours.
3. Restore instances and double hours. The result becomes 64.00 instance-hours.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


