## Overview

Azure Front Door receives requests at edge locations close to users and forwards each one to an origin in an origin group. Which origin it picks follows four documented steps: keep the healthy origins, keep the top priority, keep those within the latency sensitivity of the fastest, then split by weight. Here 600 requests a second (this example's) reach a European edge location; the origin group has West Europe and North Europe at priority 1 and East US at priority 2. You set the latency sensitivity, fail origins and change the probe interval.

## How it works

- **Healthy origins come first:** Front Door first drops disabled origins and origins whose health probes fail. Only a 200 OK response counts as healthy. If every origin in the group is unhealthy, it sends requests round robin to all of them.
- **Priority picks the active tier:** each origin has a priority from 1 to 5, and 1 is the highest. Front Door uses only the healthy origins at the top priority; East US at priority 2 gets requests only when no priority 1 origin is healthy.
- **Latency sensitivity widens the pool:** each Front Door environment measures probe latency to every origin. It keeps the origins within the latency sensitivity of the fastest one. The default is 0 ms, so only West Europe (15 ms here) gets traffic until the sensitivity reaches North Europe's 30 ms.
- **Weights split the chosen origins:** the selected origins share requests by weight, 1 to 1,000 with a default of 50. With weights 30 and 70, West Europe gets 30% and North Europe 70%.
- **Probe samples decide health:** an origin is healthy while at least SuccessfulSamplesRequired of the last SampleSize probes succeed. With 5 and 3, three failed probes in a row mark it unhealthy, 90 s at a 30 s interval in this model, and meanwhile it still gets requests.
- **Faster probes cost more requests:** a shorter interval detects failure sooner, but every edge location probes every origin. Microsoft's example: a 30 s interval and 100 POPs send each origin about 200 probes a minute; 10 s triples that.

## Try it

1. Press play at the defaults: latency sensitivity 0 ms, no origin failing, probes every 30 s. **West Europe share** reads 100%.
2. Set **Latency sensitivity** to 30 ms. **West Europe share** reads 30% and **North Europe share** 70%.
3. Set **Origins failing** to Both Europe. **East US share** reads 100%, **Unhealthy after** 90 s and **Errors before failover** 54000.
4. Set **Probe interval** to 10 s. **Unhealthy after** reads 30 s, **Errors before failover** 18000 and **Probes per origin** 600/min.

## Sources

- [Traffic routing methods for origins (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/frontdoor/routing-methods): the decision flow (available origins, priority, latency signal, weights) with its examples; priority 1 to 5, 1 highest; weight 1 to 1,000, default 50; latency sensitivity 0 ms by default; best-effort retry when a TCP connection fails; weights can look skewed at very low request rates
- [Health probes (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/frontdoor/health-probes): only 200 OK is healthy; the last n responses with at least x healthy (SampleSize, SuccessfulSamplesRequired); latency measured to the last byte over a new TCP connection; round robin when every origin fails; HEAD is the default probe method for new profiles
- [Origins and origin groups in Azure Front Door (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/frontdoor/origin): origin groups, probe interval, sample size 5 and 3 successful samples over 150 s at a 30 s interval; about 200 probes a minute per origin with 100 POPs
- [Routing architecture overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/frontdoor/front-door-routing-architecture): where origin selection happens among WAF, routes, rule sets and caching
- [az afd origin-group (Azure CLI reference, Microsoft Learn)](https://learn.microsoft.com/en-us/cli/azure/afd/origin-group): --probe-interval-in-seconds, --sample-size, --successful-samples-required and --additional-latency-in-milliseconds
