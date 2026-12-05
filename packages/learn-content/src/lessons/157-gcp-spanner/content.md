## Overview

Spanner is a distributed relational database that supports transactions and horizontal scaling. Its concurrency and replication design uses TrueTime to support externally consistent transactions.

## How it works

- **Request and resource flow:** A health signal identifies an unavailable endpoint and a recovery action prepares another usable endpoint. The example adds detection and recovery delay to estimate the interruption. DNS examples treat the second term as a resolver cache interval, so clients can observe the update at different times.
- **Worked calculation:** The example uses detection delay seconds = 60 and recovery delay seconds = 15. The displayed recovery seconds is 75.00. The arithmetic rule is x+y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The recovery calculation is a generic detection and restoration exercise. Choose keys and locality to avoid hotspots and measure cross-region transaction latency. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses detection delay seconds = 60 and recovery delay seconds = 15. The displayed recovery seconds is 75.00. The arithmetic rule is x+y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The recovery calculation is a generic detection and restoration exercise. Choose keys and locality to avoid hotspots and measure cross-region transaction latency.

## Try it

1. Press play at the defaults and inspect the displayed result. With Detection delay seconds = 60, Recovery delay seconds = 15, the recovery seconds reading is 75.
2. Double detection delay seconds. The model reports 135.00 for recovery seconds.
3. Restore detection delay seconds and double recovery delay seconds. The model reports 90.00 for recovery seconds.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Spanner documentation (Google Cloud docs)](https://cloud.google.com/spanner/docs)
