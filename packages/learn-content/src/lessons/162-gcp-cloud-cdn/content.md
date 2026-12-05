## Overview

Cloud CDN caches eligible content at the edge through supported load balancing configurations. Cache policies and keys determine whether a response is reused.

## How it works

- **Request and resource flow:** Requests first check whether a reusable response is present at the edge. A cache hit completes using that copy, while a miss reaches the origin. Subtract requests served from cache from total requests to estimate origin work, assuming one origin request per miss in this small workload.
- **Worked calculation:** The example uses total requests = 40 and cache-served requests = 8. The displayed origin requests is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** The arithmetic example subtracts cache-served requests from total requests to estimate origin traffic. Avoid including user-specific content in a broadly shared cache response. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses total requests = 40 and cache-served requests = 8. The displayed origin requests is 32.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

The arithmetic example subtracts cache-served requests from total requests to estimate origin traffic. Avoid including user-specific content in a broadly shared cache response.

## Try it

1. Press play at the defaults and inspect the displayed result. With Total requests = 40, Cache-served requests = 8, the Origin requests reading is 32.
2. Double total requests. The model reports 72.00 for origin requests.
3. Restore total requests and double cache-served requests. The model reports 24.00 for origin requests.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Cloud CDN overview (Google Cloud docs)](https://cloud.google.com/cdn/docs/overview)
