## Overview

Azure Service Bus provides queues and publish-subscribe topics with subscriptions. Consumers receive messages under settlement behavior that controls completion and redelivery.

## How it works

- **Request and resource flow:** A publisher emits messages and the delivery service forwards each publication to its matching subscriptions. The example assumes every subscription matches every message. Multiplying publication count by subscription count gives logical deliveries before retries, filtering or batching alter the transport work.
- **Worked calculation:** The example uses published messages = 4 and subscriptions = 8. The displayed logical deliveries is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The fan-out calculation multiplies publications by matching subscriptions. Handle lock expiration, retries and poison messages so a partial failure does not repeat business effects incorrectly. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses published messages = 4 and subscriptions = 8. The displayed logical deliveries is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The fan-out calculation multiplies publications by matching subscriptions. Handle lock expiration, retries and poison messages so a partial failure does not repeat business effects incorrectly.

## Try it

1. Press play at the defaults and inspect the displayed result. With Published messages = 4, Subscriptions = 8, the Logical deliveries reading is 32.
2. Double published messages. The model reports 64.00 for logical deliveries.
3. Restore published messages and double subscriptions. The model reports 64.00 for logical deliveries.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Service Bus? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/service-bus-messaging/service-bus-messaging-overview)
