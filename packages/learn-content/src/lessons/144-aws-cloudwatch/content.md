## Overview

CloudWatch collects metrics, logs and alarms to help operate AWS workloads. An alarm evaluates a metric over configured periods and can trigger actions.

## How it works

- **Request and resource flow:** Each completed request contributes to either the successful or failed count. Divide successes by all completed requests and multiply by one hundred to calculate success percentage. The example uses counts from one common observation window so the numerator and denominator describe the same traffic.
- **Worked calculation:** The example uses successful requests = 40 and failed requests = 8. The displayed success percent is 83.33. The arithmetic rule is 100*x/(x+y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The exercise measures the fraction of successful requests. Define the metric denominator and missing-data policy before making an alarm page an operator. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses successful requests = 40 and failed requests = 8. The displayed success percent is 83.33. The arithmetic rule is 100*x/(x+y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The exercise measures the fraction of successful requests. Define the metric denominator and missing-data policy before making an alarm page an operator.

## Try it

1. Press play at the defaults and inspect the displayed result. With Successful requests = 40, Failed requests = 8, the Success percent reading is 83.33.
2. Double successful requests. The model reports 90.91 for success percent.
3. Restore successful requests and double failed requests. The model reports 71.43 for success percent.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Amazon CloudWatch? (AWS docs)](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/WhatIsCloudWatch.html)
