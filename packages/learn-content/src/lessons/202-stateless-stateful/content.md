## Overview

A stateless service keeps nothing between requests that it cannot afford to lose: any replica can answer any request, and any replica can be stopped, replaced or added at any moment. A stateful service keeps data that matters, such as a cart, a session or a queue position, and must be treated with care. Here a Go cart service runs as two replicas behind NGINX on Kubernetes, and one shopper adds four items while the cart lives either in each process’s memory or in Redis.

## How it works

- **State in process memory:** a cart kept in a Go map exists only inside the replica that handled the request. With NGINX balancing round robin, the four adds alternate between cart1 and cart2, each builds half a cart, and the page shows 2 items instead of 4. Nothing fails loudly: every request returns 200.
- **Affinity only hides it:** `hash $cookie_cartid consistent` in the NGINX upstream sends every request with the same cookie to the same replica, so all four adds reach cart1 and the count is right. The state is still in one process: load is uneven, adding or removing a replica remaps some shoppers, and a replica cannot be drained until its shoppers leave.
- **Replacing a process loses its memory:** Kubernetes replaces pods on every rolling update, node drain and eviction, and restarts crashed containers. If cart1 restarts between the second and third add, the new process starts with an empty map and the shopper ends with 2 of 4 items. The Twelve-Factor App calls this disposability: processes can be started or stopped at a moment’s notice.
- **Keep state in a backing service:** with the cart in Redis (`RPUSH cart:u42 <sku>` returns the new length), each request carries an id, any replica can serve it, and the same restart costs nothing: 4 of 4. The state has moved, not vanished: Redis is now the stateful part and needs persistence, replication and backups, or runs as a Kubernetes StatefulSet with its own volume.

## Try it

1. Press play at the defaults: carts in each replica’s memory and NGINX balancing round robin. The adds alternate between cart1 and cart2, each answers with its own count, and each replica ends with 2 items. **Cart items shown** reads 2.
2. Turn on **Sticky hash in NGINX**. Every add goes to cart1 and the count climbs 1, 2, 3, 4; cart2 holds nothing. **Cart items shown** reads 4.
3. Keep sticky hashing on and turn on **Restart cart1 mid-session**. Kubernetes restarts cart1 before the third add and the count starts again at 1. **Cart items shown** reads 2.
4. Turn on **Carts in Redis**, turn sticky hashing off and keep the restart on. Each add runs RPUSH on the same Redis list from whichever replica gets it, and the restart loses nothing. **Cart items shown** reads 4.

## Sources

- [VI. Processes (The Twelve-Factor App)](https://12factor.net/processes): stateless, share-nothing processes; persistent data in a stateful backing service; memory or filesystem only as a brief, single-transaction cache; sticky sessions are a violation; session state suits a store with time-expiration such as Memcached or Redis
- [IX. Disposability (The Twelve-Factor App)](https://12factor.net/disposability): processes can be started or stopped at a moment's notice, for fast scaling, rapid deploys and robustness
- [Twelve-Factor App Methodology is now Open Source (12 Nov 2024)](https://12factor.net/blog/open-source-announcement): created by Heroku in 2011, now under open-source governance
- [Module ngx_http_upstream_module (NGINX)](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#hash): weighted round robin by default, server weight 1 by default; `hash key consistent` uses ketama so only a few keys move when servers change
- [Deployments (Kubernetes documentation)](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/): RollingUpdate is the default strategy, maxUnavailable 25% rounded down and maxSurge 25% rounded up
- [StatefulSets (Kubernetes documentation)](https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/): stable network identifiers, stable persistent storage, a sticky identity per pod
- [RPUSH (Redis documentation)](https://redis.io/docs/latest/commands/rpush/): appends to the tail, creates the list if needed, returns the length after the push
