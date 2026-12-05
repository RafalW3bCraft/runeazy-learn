## Overview

Persistent Disk provides durable block storage for Compute Engine workloads with supported zonal and regional configurations. Disk type and size influence available performance.

## How it works

- **Request and resource flow:** The application submits a block operation, the request crosses a network path and the storage service returns an acknowledgment. The model adds network and storage delay for one operation. Application queueing and the exact durability meaning of acknowledgment require separate inspection.
- **Worked calculation:** The example uses network latency ms = 4 and storage latency ms = 8. The displayed write latency ms is 12.00. The arithmetic rule is x+y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Match persistence and availability requirements to the disk configuration. A mounted filesystem and the database using it still need consistent backup and recovery procedures. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses network latency ms = 4 and storage latency ms = 8. The displayed write latency ms is 12.00. The arithmetic rule is x+y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Match persistence and availability requirements to the disk configuration. A mounted filesystem and the database using it still need consistent backup and recovery procedures.

## Try it

1. Press play at the defaults and inspect the displayed result. With Network latency ms = 4, Storage latency ms = 8, the write latency ms reading is 12.
2. Double network latency ms. The model reports 16.00 for write latency ms.
3. Restore network latency ms and double storage latency ms. The model reports 20.00 for write latency ms.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Persistent Disk (Google Cloud docs)](https://cloud.google.com/compute/docs/disks/persistent-disks)
