## Overview

SQS stores messages for consumers to process, while SNS publishes messages to subscribers. An SNS topic can fan out to several SQS queues for independently paced consumers.

## How it works

- **Request and resource flow:** A publisher emits messages and the delivery service forwards each publication to its matching subscriptions. The example assumes every subscription matches every message. Multiplying publication count by subscription count gives logical deliveries before retries, filtering or batching alter the transport work.
- **Worked calculation:** The example uses published messages = 4 and subscriptions = 8. The displayed logical deliveries is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** In the fan-out exercise iterations represent published messages and calls represent subscribers. Consumers must handle redelivery and acknowledge only after completing the intended work. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses published messages = 4 and subscriptions = 8. The displayed logical deliveries is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

In the fan-out exercise iterations represent published messages and calls represent subscribers. Consumers must handle redelivery and acknowledge only after completing the intended work.

## Try it

1. Press play at the defaults and inspect the displayed result. With Published messages = 4, Subscriptions = 8, the Logical deliveries reading is 32.
2. Double published messages. The model reports 64.00 for logical deliveries.
3. Restore published messages and double subscriptions. The model reports 64.00 for logical deliveries.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Amazon Simple Queue Service? (AWS docs)](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html)
- [Amazon SNS overview](https://docs.aws.amazon.com/sns/latest/dg/welcome.html)
