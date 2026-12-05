## Overview

Cosmos DB offers strong, bounded staleness, session, consistent prefix and eventual consistency levels. The selected level changes what reads can observe and which guarantees an application can rely on.

## How it works

- **Request and resource flow:** A write becomes visible to replicas according to replication progress and the requested consistency guarantee. Strong consistency targets the latest committed value. Bounded staleness limits lag, session consistency provides guarantees within a session, consistent prefix preserves write order and eventual consistency permits convergence over time. The arithmetic example tracks a simplified remaining propagation interval.
- **Worked calculation:** The example uses write propagation seconds = 60 and read delay seconds = 15. The displayed remaining lag seconds is 45.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The delay model is illustrative and does not reproduce Cosmos DB consistency. Session guarantees depend on preserving the relevant session context across requests. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses write propagation seconds = 60 and read delay seconds = 15. The displayed remaining lag seconds is 45.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The delay model is illustrative and does not reproduce Cosmos DB consistency. Session guarantees depend on preserving the relevant session context across requests.

## Try it

1. Press play at the defaults and inspect the displayed result. With Write propagation seconds = 60, Read delay seconds = 15, the Remaining lag seconds reading is 45.
2. Double write propagation seconds. The model reports 105.00 for remaining lag seconds.
3. Restore write propagation seconds and double read delay seconds. The model reports 30.00 for remaining lag seconds.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Consistency levels in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels)
