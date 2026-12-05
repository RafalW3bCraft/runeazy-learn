## Overview

Cloud Load Balancing is Google Cloud's family of load balancers. This lesson follows one of them, the global external Application Load Balancer: a single IP address in front of backends in several regions. A request enters Google's network at the Google Front End (GFE) nearest the user and goes to the closest region that still has capacity, and you define that capacity yourself for each backend. Here 1,200 requests a second arrive for one backend service with an instance group in us-central1, europe-west1 and asia-east1, each instance set to take 100 requests a second. You choose where the users are, how many instances each region runs, and the capacity scaler of the European backend.

## How it works

- **One anycast address worldwide:** in Premium Tier the load balancer's one external IP address is global anycast, advertised from all of Google's points of presence. A request reaches the GFE nearest the client, which terminates TLS and chooses a region for it.
- **Capacity is a target you set:** each backend, an instance group or network endpoint group, has a balancing mode, a target capacity and a capacity scaler. In RATE mode with max-rate-per-instance 100, a group of 5 instances has a target of 500 requests a second. UTILIZATION mode measures the CPU utilization of the VMs instead.
- **The closest region fills first:** GFEs choose the closest region, by network round-trip time, among the regions whose backends have capacity. While every region can carry the users near it, every request is served in its closest region.
- **Overflow goes to the next region:** when all backends in the closest region are at capacity, the extra requests spill over to the next closest region. 800 requests a second from Europe against a target of 500 send 300 to us-central1.
- **The target is not a circuit breaker:** when every backend is at its target, new requests are still sent, overfilling all of them proportionally. 1,200 requests a second for 1,000 of capacity puts each region at 120% of its target. The load balancer rejects nothing; the backends are overloaded.
- **A scaler of zero drains a region:** a capacity scaler of 0 drains a backend, and 0.1 to 1.0 use that share of its target. Google recommends this over failing health checks to move traffic away from a region, and auto-capacity draining, if you enable it, does the same when fewer than 25% of a backend's instances pass health checks.

## Try it

1. Press play at the defaults: users spread evenly, 5 instances per region. **Sent to another region** reads 0/s and **Served in closest region** 100%.
2. Set **Users** to Mostly in Europe. **Sent to another region** reads 300/s, and **us-central1 load** rises to 500/s of 500.
3. Set **Europe capacity scaler** to 0 (drained). **Above target capacity** reads 200/s and **us-central1 load** 600/s of 500.
4. Set **Instances per region** to 6. **Above target capacity** returns to 0/s.

## Sources

- [Request distribution for external Application Load Balancers (Cloud Load Balancing docs)](https://docs.cloud.google.com/load-balancing/docs/https/request-distribution): in Premium Tier each load balancer IP address is global anycast; first-layer GFEs select the closest region with capacity by network round-trip time and can spill requests to other regions when the first-choice region is full; to direct traffic away from a region, set the capacity scaler to zero
- [Backend services overview (Cloud Load Balancing docs)](https://docs.cloud.google.com/load-balancing/docs/backend-service): balancing mode, target capacity and capacity scaler; max-rate-per-instance X with N instances gives a target of N * X requests a second; the target capacity is not a circuit breaker; when all zones have reached target capacity, new requests are distributed by overfilling proportionally
- [Advanced load balancing optimizations (Cloud Load Balancing docs)](https://docs.cloud.google.com/load-balancing/docs/service-lb-policy): the default algorithm fills the closest region and overflows to the next closest; auto-capacity draining below 25% healthy and undraining at 35% for 60 seconds; failover threshold of 70 by default; traffic isolation (in Preview)
- [Cloud Load Balancing overview (Google Cloud docs)](https://docs.cloud.google.com/load-balancing/docs/load-balancing-overview): a single anycast IP address is the frontend for backends in regions around the world; Google Front Ends in over 80 locations
- [Application capacity optimizations with global load balancing (Cloud Load Balancing docs)](https://docs.cloud.google.com/load-balancing/docs/tutorials/about-capacity-optimization-with-global-lb): when all regions are at or above capacity every region gets the same relative level of overflow; an overflowing request is still terminated at the GFE closest to the user (last reviewed 2018)
