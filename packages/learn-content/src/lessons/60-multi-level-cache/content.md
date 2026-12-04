## Overview

The Caching topic put one shared cache, Redis, in front of the database. Cache-aside, hit rate, LRU and TTLs work the same way here (see Caching). This topic adds a second layer: a small cache in each app server's **own memory**, in front of Redis.

A read now tries the fastest place first. The server's own memory answers in about 100 nanoseconds. Redis is about 1 ms away, because every read crosses the network. The database takes about 5 ms. Each layer only sees what the one before it missed.

The shop runs three app servers. Product 42, the kettle on the front page, is read hundreds of times a minute. With a local layer, most of those reads never leave the server. The price is that there are now three copies of the kettle, one per server, and when its price changes, Redis can be told in one command but the three servers cannot. Keeping those copies fresh is most of this topic.

## How it works

- **The cache layers:** between a shopper and the database there can be several caches, each closer and smaller than the next: the browser's own cache, a CDN edge (see Content Delivery Network), the app server's memory, a shared cache such as Redis, and the database's own buffer cache. A read stops at the first layer that has the answer, so each layer only sees what the layers in front of it missed.
- **In-process cache:** a cache inside the app server's own process, such as an LRU map in Node (lru-cache) or Caffeine in Java. A hit is a lookup in memory the process already owns: about 100 ns, no network, no serialisation. It costs memory on every server, and it holds a separate copy on each: three servers that read product 42 hold it three times. A restart or deploy empties it.
- **Misses multiply:** what reaches the database is the product of the miss rates of the layers before it. If the shop's local caches answer 60% of reads and Redis answers 90% of what is left, the database sees 0.4 x 0.1 = 4% of reads. The average read takes about 0.6 ms, against about 1.25 ms with Redis alone. Redis's own hit rate drops when a local layer is added, because it now sees only the less popular items the locals missed.
- **Stale local copies:** when a price changes, the app deletes the key from Redis, and its own local copy. The other servers do not know: each keeps serving its old copy until that entry's TTL runs out. With a 60-second TTL, a shopper can see the old price for up to a minute, and two shoppers on two servers can see two prices.
- **Pub/sub and short TTLs:** two ways to bound that. With **pub/sub**, the writer publishes the key on a channel every server subscribes to (`PUBLISH cache:invalidate product:42`), and each server drops its copy within a millisecond or so. Delete from Redis first, then publish, or a server can refill from the old Redis copy. Redis pub/sub is fire and forget: a server that was disconnected misses messages, so keep a **short TTL** too, a few seconds to a minute, as the safety net. A short TTL alone also works, at the cost of more misses. Redis 6 and later can do the tracking itself: with `CLIENT TRACKING` it remembers which keys a client read and pushes it an invalidation when one changes.
- **When a local layer pays:** it pays for data that is hot, small and rarely changes: settings, feature flags, the product catalogue, the front page. It does not pay for per-user data such as carts or sessions, which each server sees too rarely to hit and only fills memory, or for data that must be exact right now, such as stock levels or a balance, where a stale copy is a wrong answer.

## Real world

Stack Overflow describes this design in detail. Each web server keeps an in-memory cache, its "L1", in front of a shared Redis, its "L2". On a miss in both it reads SQL Server and fills both layers. When one web server removes a key, it publishes the key over Redis pub/sub, and the other web servers drop their copies.

Other common shapes: Caffeine or Guava in front of Redis in Java services, and Spring's `@Cacheable` backed by a custom two-level cache manager. Redis 6 and later can also push invalidations itself: client-side caching (`CLIENT TRACKING`) tells a client when a key it read has changed.

## Try it

1. Press play and let the caches fill from empty. Over about 45 seconds **Local hit rate** on each **APP SERVER** climbs to about 60%, **Redis hit rate** on the **SHARED CACHE (REDIS)** to about 70%, and **Database reads / s** stays under 1. Green packets that stop at an app server never cross the network. **Average fetch time** on **SHOPPERS** falls to well under 1 ms.
2. Turn off **In-process cache**. Every read now crosses the network to Redis: **Redis reads / s** rises to match **Traffic**, about 6, and **Average fetch time** rises to about 1.1 ms or more. Redis's own hit rate goes up, because it now sees the popular items too.
3. Turn it back on, set **Price changes** to 60 / min and **Local TTL** to 60 s. Orange answers start to come straight back from the app servers: those are old prices from a copy the server kept. **Stale pages** on **SHOPPERS** climbs past 10%, often 20% or more.
4. Turn on **Invalidate over pub/sub**. The servers restart with the new code, so their caches start empty. Now each price change is followed by blue messages from **SHARED CACHE (REDIS)** to the other two servers, which drop their copy at once, and **Stale pages** falls to about 0. Turn it off again and try **Local TTL** at 2 s instead: stale pages fall too, but so does the **Local hit rate**.
5. Turn pub/sub off and set **What is cached** to **Per-user carts**: 300 shoppers, each reading only their own cart. **Local hit rate** falls below 20%, the local caches fill with carts nobody asks for again on that server, **Database reads / s** rises above 2 while Redis warms up, and **Average fetch time** rises above 2.5 ms.

## Sources

- [Stack Overflow: How We Do App Caching - 2019 Edition (Aug 6, 2019)](https://nickcraver.com/blog/2019/08/06/stack-overflow-how-we-do-app-caching/): local memory then Redis read order, ~100 ns memory vs 0.17 ms Redis round trip, DEL/UNLINK then publish to purge other servers, 2 Redis servers per data centre with 256 GB, 86,982 commands/s peak, 18-20 ms question pages
- [Stack Overflow: The Architecture - 2016 Edition (Feb 17, 2016)](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/): 9 primary web servers, L1 local cache and L2 Redis, pub/sub to clear L1s, SQL Server AlwaysOn clusters
- [Client-side caching reference (Redis docs)](https://redis.io/docs/latest/develop/reference/client-side-caching/): Redis 6 added client-side caching; CLIENT TRACKING default mode remembers keys a client read and sends invalidations
- [Redis Pub/sub (Redis docs)](https://redis.io/docs/latest/develop/pubsub/): at-most-once delivery; a disconnected subscriber loses the message
- [isaacs/node-lru-cache source (src/index.ts)](https://github.com/isaacs/node-lru-cache): key/value arrays with next/prev index arrays, ttl and ttlAutopurge options
