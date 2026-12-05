## Overview

Azure Load Balancer distributes transport-layer traffic, while Application Gateway routes web traffic using HTTP-aware configuration. Frontend listeners, backend pools and probes define request delivery.

## How it works

- **Request and resource flow:** Requests enter the service and are distributed over replicas or capacity units. The example assumes every unit sustains the same measured request rate. Divide the incoming rate by that capacity and round up to find the smallest whole number of units that can carry the idealized steady load.
- **Worked calculation:** The example uses requests per second = 40 and per-replica requests per second = 8. The displayed replicas required is 5.00. The arithmetic rule is ceil(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Choose according to protocol and routing requirements. Backend replicas still need enough measured capacity and working application health checks. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses requests per second = 40 and per-replica requests per second = 8. The displayed replicas required is 5.00. The arithmetic rule is ceil(x/y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Choose according to protocol and routing requirements. Backend replicas still need enough measured capacity and working application health checks.

## Try it

1. Press play at the defaults and inspect the displayed result. With Requests per second = 40, Per-replica requests per second = 8, the replicas required reading is 5.
2. Double requests per second. The model reports 10.00 for replicas required.
3. Restore requests per second and double per-replica requests per second. The model reports 3.00 for replicas required.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Application Gateway? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/application-gateway/overview)
- [Azure Load Balancer overview](https://learn.microsoft.com/en-us/azure/load-balancer/load-balancer-overview)
