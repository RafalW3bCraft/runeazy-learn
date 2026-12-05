## Overview

Azure Cache for Redis provides a managed Redis-compatible caching service. Microsoft has announced retirement and migration guidance toward Azure Managed Redis.

## How it works

- **Request and resource flow:** Cached entries share a memory budget with engine metadata, replication buffers and other reserved state. The example reserves a fixed amount and subtracts it from total capacity. The remaining value describes the available data budget, with a floor of zero when the reservation exceeds capacity.
- **Worked calculation:** The example uses cache capacity gib = 40 and reserved memory gib = 8. The displayed available cache gib is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Use the linked retirement guidance when planning new deployments or migration. The memory exercise teaches cache budgeting while compatibility and migration steps depend on the selected service. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses cache capacity gib = 40 and reserved memory gib = 8. The displayed available cache gib is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Use the linked retirement guidance when planning new deployments or migration. The memory exercise teaches cache budgeting while compatibility and migration steps depend on the selected service.

## Try it

1. Press play at the defaults and inspect the displayed result. With Cache capacity GiB = 40, Reserved memory GiB = 8, the Available cache GiB reading is 32.
2. Double cache capacity gib. The model reports 72.00 for available cache gib.
3. Restore cache capacity gib and double reserved memory gib. The model reports 24.00 for available cache gib.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Cache for Redis? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/cache-overview)
- [Retirement and migration guidance](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/retirement-faq)
