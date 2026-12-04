## Overview

A **load balancer** sits in front of a group of identical servers and decides which one handles each request. Customers only ever talk to the load balancer, so they never need to know how many servers are behind it, or which ones are alive.

That gives you two things. You can scale **horizontally**: add more ordinary servers instead of buying one giant machine. And the site stays up when a server dies, because the load balancer stops sending traffic to it.

In this lesson the load balancer is **NGINX**, one of the most widely used, in front of Node.js app servers.

## How it works

- **Round robin:** servers take turns: A, B, C, A, B, C. Simple and fair when every request costs about the same. It is what NGINX does if you configure nothing.
- **Least connections:** each request goes to the server with the fewest requests still in flight. Better when some requests are much slower than others (`least_conn;` in NGINX).
- **Passive health checks:** NGINX notices a server is down when a connection to it fails. It then keeps that server out of rotation for a while (`max_fails=1 fail_timeout=5s`) and tries again later. Active checks, where the balancer polls a `/health` URL on a timer, come with NGINX Plus, HAProxy, Envoy and cloud load balancers.
- **Retries:** when a connection fails, NGINX sends the same request to the next server (`proxy_next_upstream`), so the customer usually never sees the failure. A `GET` the dead server had already started is re-sent too, but a `POST` it had received is not, so that one fails.
- **Capacity and queues:** each server can only work on so many requests at once. Extra requests wait in line; when the line is full the server answers `503 Service Unavailable`.
- **Layer 4 vs layer 7:** a layer 4 balancer forwards TCP connections without reading them. A layer 7 balancer like NGINX reads the HTTP request, so it can route by path, add headers and retry.

## Real world

NGINX and HAProxy are the classic software load balancers; in the cloud the same job is done by AWS Application Load Balancer or Google Cloud Load Balancing. Large sites stack them: a layer 4 balancer spreads connections across many layer 7 balancers, which spread requests across app servers.

The load balancer itself must not be a single point of failure, so production setups run at least two, with a floating IP address or DNS moving traffic to the survivor.

## Sources

- [NGINX, ngx_http_upstream_module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html): weighted round-robin by default; least_conn; max_fails 1 and fail_timeout 10 seconds by default; active health checks in the commercial subscription; hash with optional ketama consistent hashing
- [NGINX, proxy_next_upstream](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_next_upstream): default error timeout; POST, LOCK and PATCH requests already sent are not passed to the next server (1.9.13)
- [NGINX source, ngx_http_upstream_round_robin.c](https://github.com/nginx/nginx/blob/master/src/http/ngx_http_upstream_round_robin.c): smooth weighted round-robin; a failure lowers effective weight by weight / max_fails, which then grows back by one per selection
- [Linux kernel, IPVS sysctl](https://www.kernel.org/doc/html/latest/networking/ipvs-sysctl.html) and [ip_vs_proto_tcp.c](https://github.com/torvalds/linux/blob/master/net/netfilter/ipvs/ip_vs_proto_tcp.c): expire_nodest_conn 0 silently drops packets for a removed server; established TCP entries time out after 15 minutes, FIN_WAIT after 2
- [Eisenbud et al., Maglev: A Fast and Reliable Software Network Load Balancer (NSDI 2016)](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/) and [Google Cloud blog (17 March 2016)](https://cloud.google.com/blog/products/gcp/google-shares-software-network-load-balancer-design-powering-gcp-networking): serving Google since 2008; one machine saturates 10 Gbps with small packets; ECMP, BGP, GRE, direct server return, 5-tuple connection tracking and Maglev hashing; first deployed in active-passive pairs; a million requests per second with no pre-warming
