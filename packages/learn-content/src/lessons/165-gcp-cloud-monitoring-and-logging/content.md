## Overview

Cloud Monitoring tracks metrics and alert conditions, while Cloud Logging stores and queries log entries. Correlating both helps explain user-visible failures.

## How it works

- **Request and resource flow:** Each completed request contributes to either the successful or failed count. Divide successes by all completed requests and multiply by one hundred to calculate success percentage. The example uses counts from one common observation window so the numerator and denominator describe the same traffic.
- **Worked calculation:** The example uses successful requests = 40 and failed requests = 8. The displayed success percent is 83.33. The arithmetic rule is 100*x/(x+y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Define a request success metric with a clear time window. The success fraction in this exercise needs traffic context and a meaningful alert threshold. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses successful requests = 40 and failed requests = 8. The displayed success percent is 83.33. The arithmetic rule is 100*x/(x+y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Define a request success metric with a clear time window. The success fraction in this exercise needs traffic context and a meaningful alert threshold.

## Try it

1. Press play at the defaults and inspect the displayed result. With Successful requests = 40, Failed requests = 8, the Success percent reading is 83.33.
2. Double successful requests. The model reports 90.91 for success percent.
3. Restore successful requests and double failed requests. The model reports 71.43 for success percent.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Cloud Monitoring overview (Google Cloud docs)](https://cloud.google.com/monitoring/docs/monitoring-overview)
- [Cloud Logging overview](https://cloud.google.com/logging/docs/overview)
