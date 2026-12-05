## Overview

Azure has two regional load balancers that look alike from a client's side and work very differently. Azure Load Balancer works at layer 4: it passes TCP and UDP flows through to backend servers without reading what is inside them. Application Gateway works at layer 7: it ends the TLS connection, reads each HTTP request and can send it to a backend pool by its URL path, but it runs on instances that autoscaling has to add when traffic grows. Here a shop receives 1,000 requests a second, 30% of them for /video/*, served by a web pool and a video pool. You choose the front end, the gateway's minimum instance count and a burst of traffic.

## How it works

- **Load Balancer spreads flows by hash:** Load Balancer distributes inbound flows to the instances of a backend pool. By default it uses a five-tuple hash of source IP, source port, destination IP, destination port and protocol, so a new connection from the same client can land on a different server. Session persistence uses a two- or three-tuple hash instead.
- **A rule maps a port to one pool:** a load-balancing rule maps a frontend IP configuration and port to a backend pool. Several rules can target different pools, but only by frontend port and protocol. The URL path is never read, so with one rule for port 443 every /video/* request reaches the web pool.
- **Application Gateway routes by URL path:** a path-based routing rule binds a listener to a URL path map. Requests for /video/* go to the video pool, and anything that matches no path rule goes to the default pool. Rules are processed in the order listed, so put wildcard paths last.
- **Capacity units size the gateway:** each Application Gateway v2 instance handles at least 10 capacity units. For Standard_v2 a compute unit handles about 50 connections a second with an RSA 2048-bit TLS certificate, so one instance takes about 500 new TLS connections a second in this example.
- **New instances take minutes:** with autoscaling, the gateway adds instances as traffic grows, but for the Standard tier a new instance takes approximately three to five minutes to provision. Until then a burst lands on the instances already running and can cause latency or loss of traffic.
- **Minimum instances absorb the burst:** the minimum instance count, 0 to 100, keeps that many instances running even without traffic, and each reserves 10 capacity units that are billed while the gateway runs. The maximum defaults to 10 instances if you do not set it, and can go up to 125.

## Try it

1. Press play at the defaults: Application Gateway, minimum 2 instances, no burst. **At risk while scaling** reads 0/s and **Video pool requests** 300/s.
2. Set **Burst** to 3x (3,000/s). **At risk while scaling** reads 2000/s and **Instances after scaling** 6.
3. Set **Minimum instances** to 6. **At risk while scaling** returns to 0/s and **Reserved capacity units** reads 60.
4. Set **Front end** to Load Balancer (layer 4). **Sent to the wrong pool** reads 900/s and **Video pool requests** 0/s.

## Sources

- [What is Azure Load Balancer? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/load-balancer/load-balancer-overview): Load Balancer operates at layer 4 and distributes inbound flows to backend pool instances according to load-balancing rules and health probes; it scales to millions of flows
- [Azure Load Balancer distribution modes (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/load-balancer/distribution-mode-concepts): five-tuple hash by default; session persistence by Client IP (two-tuple) or Client IP and protocol (three-tuple); loadDistribution Default, SourceIP, SourceIPProtocol
- [Azure Load Balancer components (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/load-balancer/components): a load balancer rule maps a frontend IP configuration and port to the backend pool; several rules with different pools split traffic by frontend port and protocol
- [Load balancing options (Azure Architecture Center)](https://learn.microsoft.com/en-us/azure/architecture/guide/technology-choices/load-balancing-overview): Load Balancer is a passthrough layer 4 service without layer 7 capabilities; Application Gateway is a terminating proxy load balancer with path-based routing
- [URL Path Based Routing overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/application-gateway/url-route-overview): /video/* to VideoServerPool, the default pool when no path matches; path rules processed in order
- [Scaling Application Gateway v2 and WAF v2 (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/application-gateway/application-gateway-autoscaling-zone-redundant): minimum instance count 0 to 100, maximum up to 125 and 10 by default; a new instance takes approximately three to five minutes for the Standard tier; up to 10 capacity units per instance
- [Application Gateway high traffic support (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/application-gateway/high-traffic-support): autoscaling takes three to five minutes, and short spikes until then may cause latency or loss of traffic; set the minimum instance count so that bursts are absorbed
- [Understanding pricing for Application Gateway (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/application-gateway/understanding-pricing): a capacity unit is 2,500 persistent connections, 2.22 Mbps or 1 compute unit; a Standard_v2 compute unit handles about 50 connections a second with RSA 2048-bit TLS; the minimum instance count reserves 10 capacity units per instance
