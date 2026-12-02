## Overview

In a **microservices** architecture, a big app is split into small services that each own one job, such as users, orders, or payments. An **API gateway** is the single front door in front of them. Clients call one address, and the gateway checks each request and forwards it to the right service.

Clients stay simple, and shared rules like login checks live in one place. Teams can deploy and scale their own service independently. Containing a failure to one service is a design goal, not a given: it holds only when the services that call it give up quickly and keep a fallback.

## How it works

- **Single entry point:** web and mobile apps only know one URL, like api.example.com. The gateway hides where services run, so you can move or split them freely.
- **Auth at the edge:** the gateway checks the login token once and rejects bad requests with 401 Unauthorized before they reach any service. Services can trust what arrives only if nothing can reach them around the gateway, which is why many teams also use mutual TLS between services. The gateway knows who is calling; only the service knows whether that caller may touch order 1043, so each service still checks access to every object it returns.
- **Routing by path:** /users goes to the Users service, /orders to Orders, /payments to Payments.
- **Cross-cutting concerns:** rate limiting, TLS termination, logging, metrics, and request IDs are handled in the gateway, so every service does not have to rebuild them.
- **Services own their data and deploys:** each service has its own database and release schedule. Others reach that data only through its API, which keeps teams independent. It does not by itself stop failures spreading: if Checkout calls Payments on every request and waits with no timeout, Checkout's connections fill with waiting calls and Checkout fails too. Timeouts, a separate connection pool for each dependency (a bulkhead), circuit breakers and fallbacks are what keep a failure inside one service.
- **Bottleneck and single point of failure:** every request passes through the gateway, so if it is down, everything is down. Run several gateway instances behind a load balancer, across zones, and keep the gateway thin.

## Real world

AWS API Gateway, Kong, and Nginx are widely used as API gateways: they terminate TLS, check API keys or tokens, apply rate limits, and route paths to backend services. In Kubernetes the Gateway API is the project's newer, role-oriented way to configure this front door, alongside the older Ingress API.

Netflix is a well-known microservices pioneer. It built and open-sourced Zuul, an edge gateway that routes requests from its apps to many backend services.

## Try it

1. Watch the defaults. Requests leave **WEB & MOBILE APPS** in three colours: blue **/users**, yellow **/orders**, and green **/payments**. Red **No login** requests stop at the **API GATEWAY** and **Blocked at gateway (401)** climbs.
2. Turn **Gateway checks login** off. Red packets now reach the services, and **Got in without login** starts counting on the gateway. Turn it back on.
3. Click **PAYMENTS SERVICE** and press **Simulate failure**. Only green packets turn red at that service, and only **/payments success** drops. **/users success** and **/orders success** stay at 100%, because in this model no service calls Payments. The example *One slow service* shows how a failure spreads when callers share a connection pool.
4. Press **Bring back online**, then click **API GATEWAY** and press **Simulate failure**. Every request now dies at the front door and all three success numbers fall. This is why gateways run as several redundant copies.
5. Press **Reset**, then raise **Requests without login** to 50% and **Traffic** to 8 requests a second. Watch the gateway reject more bad calls.

## Sources

- [Azure Architecture Center: Bulkhead pattern, Context and problem; Solution](https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead)
- [Azure Architecture Center: Circuit Breaker pattern, Solution (Closed, Open, Half-Open)](https://learn.microsoft.com/en-us/azure/architecture/patterns/circuit-breaker)
- [OWASP API Security Top 10 2023: API1 Broken Object Level Authorization, How To Prevent](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/)
- [Kubernetes Gateway API](https://gateway-api.sigs.k8s.io/)
