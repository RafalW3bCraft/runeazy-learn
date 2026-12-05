## Overview

Cloud Run functions provides an event-driven function experience on Cloud Run infrastructure. Triggers deliver inputs and the platform manages execution resources.

## How it works

- **Request and resource flow:** A trigger supplies an event to the function runtime, the handler executes, and the invocation completes or fails. The model accumulates memory multiplied by execution duration. Handler work and retries affect that resource consumption even when the platform manages the underlying machines.
- **Worked calculation:** The example uses allocated gib = 4 and execution seconds = 8. The displayed execution gib-seconds is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Make event handling idempotent and define retry behavior. The resource calculation uses allocated memory times invocation duration with illustrative inputs. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses allocated gib = 4 and execution seconds = 8. The displayed execution gib-seconds is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Make event handling idempotent and define retry behavior. The resource calculation uses allocated memory times invocation duration with illustrative inputs.

## Try it

1. Press play at the defaults and inspect the displayed result. With Allocated GiB = 4, Execution seconds = 8, the execution GiB-seconds reading is 32.
2. Double allocated gib. The model reports 64.00 for execution gib-seconds.
3. Restore allocated gib and double execution seconds. The model reports 64.00 for execution gib-seconds.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Cloud Run functions overview (Google Cloud docs)](https://cloud.google.com/run/docs/functions/overview)
