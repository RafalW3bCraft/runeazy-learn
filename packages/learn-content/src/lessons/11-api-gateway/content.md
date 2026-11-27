## Overview

In a **microservices** architecture, a big app is split into small services that each own one job, such as users, orders, or payments. An **API gateway** is the single front door in front of them. Clients call one address, and the gateway checks each request and forwards it to the right service.

Clients stay simple, and shared rules like login checks live in one place. Teams can deploy and scale their own service independently, and a problem in one service does not take down the whole app.

## How it works

- **Single entry point:** web and mobile apps only know one URL, like api.example.com. The gateway hides where services run, so you can move or split them freely.
- **Auth at the edge:** the gateway checks the login token once and rejects bad requests with 401 Unauthorized before they reach any service. Services can trust what arrives only if nothing can reach them around the gateway, which is why many teams also use mutual TLS between services.
- **Routing by path:** /users goes to the Users service, /orders to Orders, /payments to Payments.
- **Cross-cutting concerns:** rate limiting, TLS termination, logging, metrics, and request IDs are handled in the gateway, so every service does not have to rebuild them.
- **Services own their data and deploys:** each service has its own database and release schedule. Others reach that data only through its API, which keeps teams independent and limits failure to one service.
- **Bottleneck and single point of failure:** every request passes through the gateway, so if it is down, everything is down. Run several gateway instances behind a load balancer, across zones, and keep the gateway thin.

## Real world

AWS API Gateway, Kong, and Nginx are widely used as API gateways: they terminate TLS, check API keys or tokens, apply rate limits, and route paths to backend services. In Kubernetes the Gateway API is now the standard way to configure this front door; the community ingress-nginx controller was retired in 2026.

Netflix is a well-known microservices pioneer. It built and open-sourced Zuul, an edge gateway that routes requests from its apps to many backend services.

## Try it

1. Watch the defaults. Requests leave **WEB & MOBILE APPS** in three colours: blue **/users**, yellow **/orders**, and green **/payments**. Red **No login** requests stop at the **API GATEWAY** and **Blocked at gateway (401)** climbs.
2. Turn **Gateway checks login** off. Red packets now reach the services, and **Got in without login** starts counting on the gateway. Turn it back on.
3. Click **PAYMENTS SERVICE** and press **Simulate failure**. Only green packets turn red at that service, and only **/payments success** drops. **/users success** and **/orders success** stay at 100%.
4. Press **Bring back online**, then click **API GATEWAY** and press **Simulate failure**. Every request now dies at the front door and all three success numbers fall. This is why gateways run as several redundant copies.
5. Press **Reset**, then raise **Requests without login** to 50% and **Traffic** to 8 requests a second. Watch the gateway reject more bad calls.
