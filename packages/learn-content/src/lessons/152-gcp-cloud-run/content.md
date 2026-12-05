## Overview

Cloud Run runs containers on a managed platform and can scale instances according to service configuration and demand. Container startup and configured concurrency influence request handling.

## How it works

- **Request and resource flow:** Incoming requests occupy execution slots while their handlers run. The model assumes each slot processes one independent request in a fixed number of milliseconds. Divide a thousand milliseconds times slot count by service time to obtain ideal requests per second before queueing and shared-resource contention.
- **Worked calculation:** The example uses concurrent request slots = 4 and service time ms = 8. The displayed requests per second is 500.00. The arithmetic rule is 1000*x/y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The capacity exercise assumes independent request slots at a fixed service time. Measure behavior under concurrent requests and set minimum instances when startup latency matters. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses concurrent request slots = 4 and service time ms = 8. The displayed requests per second is 500.00. The arithmetic rule is 1000*x/y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The capacity exercise assumes independent request slots at a fixed service time. Measure behavior under concurrent requests and set minimum instances when startup latency matters.

## Try it

1. Press play at the defaults and inspect the displayed result. With Concurrent request slots = 4, Service time ms = 8, the requests per second reading is 500.
2. Double concurrent request slots. The model reports 1000.00 for requests per second.
3. Restore concurrent request slots and double service time ms. The model reports 250.00 for requests per second.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Cloud Run (Google Cloud docs)](https://cloud.google.com/run/docs/overview/what-is-cloud-run)
