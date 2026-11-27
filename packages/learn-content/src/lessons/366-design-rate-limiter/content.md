## Overview

A rate limiter protects an API and enforces a plan: API key k-42 may make 5 requests a minute, wherever they come from. The hard part is not counting, it is counting in one place when the traffic arrives at many edges at once. Envoy, the open-source proxy, offers both answers: a local token bucket in each proxy, and global rate limiting through a separate service (envoyproxy/ratelimit) that keeps the counters in Redis.

## How it works

- **Count per key per window:** For each request Envoy sends descriptors, such as the API key, to the rate limit service. The service increments a Redis counter named after the key and the current window, one minute here, with an expiry, and compares the result with the configured limit: OK, or OVER_LIMIT, which Envoy turns into HTTP 429 with the header `x-envoy-ratelimited`.
- **One budget across regions:** When every regional Envoy asks the same service, k-42's requests from all 3 regions add up in one counter. It sends 6 through each region, 18 in all; the first 5 are allowed and 13 get 429, whatever the number of regions.
- **Local buckets multiply the limit:** Envoy's local_ratelimit filter keeps a token bucket in each proxy, with no network call. It is fast and has no shared dependency, but each region only sees its own traffic: 3 regions each admit 5, so 15 get through, 10 more than the plan allows. Local limits suit protecting a backend from overload; a per-customer quota needs a shared count, or a limit split between regions.
- **Fail open, fail fast:** The global check sits on every request's path, so it gets a short timeout. If the service does not answer, Envoy's `failure_mode_deny` decides; it is false by default, so the request is allowed. Many deployments also put a generous local limit in front of the global one, so the shared service is only asked about traffic that is plausible.

## Try it

1. Press play at the defaults: 3 active regions, shared budget on. Every regional Envoy asks the rate limit service, which counts in Redis; 5 requests reach the API and the rest are answered 429. **Excess admitted** reads 0 and **Rejected 429** reads 13.
2. Set **Shared budget** to Off and keep **Active regions** at 3. Each Envoy uses its local bucket. **Excess admitted** reads 10 and **Rejected 429** reads 3.
3. Set **Active regions** to 6 and keep **Shared budget** Off. **Requests sent** reads 36 and **Excess admitted** reads 25.

## Sources

- [Envoy: global rate limiting](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/other_features/global_rate_limiting)
- [Envoy: local rate limit filter](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/local_rate_limit_filter)
- [Envoy: rate limit filter (failure_mode_deny, x-envoy-ratelimited)](https://www.envoyproxy.io/docs/envoy/latest/configuration/http/http_filters/rate_limit_filter)
- [envoyproxy/ratelimit on GitHub](https://github.com/envoyproxy/ratelimit)
