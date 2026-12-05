## Overview

Firestore stores documents and supports queries over indexed fields. Bigtable stores wide-column data organized by row key and is designed for large key-oriented workloads.

## How it works

- **Request and resource flow:** Requests enter the service and are distributed over replicas or capacity units. The example assumes every unit sustains the same measured request rate. Divide the incoming rate by that capacity and round up to find the smallest whole number of units that can carry the idealized steady load.
- **Worked calculation:** The example uses requests per second = 40 and per-replica requests per second = 8. The displayed replicas required is 5.00. The arithmetic rule is ceil(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Choose using access patterns and data model, then measure throughput per key range. This exercise models generic request capacity and does not equate the two query engines. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses requests per second = 40 and per-replica requests per second = 8. The displayed replicas required is 5.00. The arithmetic rule is ceil(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Choose using access patterns and data model, then measure throughput per key range. This exercise models generic request capacity and does not equate the two query engines.

## Try it

1. Press play at the defaults and inspect the displayed result. With Requests per second = 40, Per-replica requests per second = 8, the replicas required reading is 5.
2. Double requests per second. The model reports 10.00 for replicas required.
3. Restore requests per second and double per-replica requests per second. The model reports 3.00 for replicas required.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Firestore overview (Google Cloud docs)](https://cloud.google.com/firestore/native/docs/overview)
- [Bigtable overview](https://cloud.google.com/bigtable/docs/overview)
