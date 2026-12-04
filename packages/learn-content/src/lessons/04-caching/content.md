## Overview

A **cache** is a small, fast store that keeps copies of data you read often. Instead of asking the slow database every time, the app checks the cache first. Reading from memory takes microseconds. Reading from a database can take milliseconds.

Real traffic is lopsided: a few popular items get most of the requests. So even a small cache can answer most reads, cut response times and protect the database from overload.

## How it works

- **Cache-aside:** the app checks the cache first. On a hit, it returns the value. On a miss, it reads the database, returns the value and writes it into the cache for next time.
- **Hit rate:** the share of reads the cache answers. A higher hit rate means faster responses and fewer database reads.
- **LRU eviction:** a cache has limited memory. When it is full, a Least Recently Used policy throws out the item nobody has asked for in the longest time.
- **TTL and invalidation:** cached data can go stale when the database changes. You either give entries a time to live, or delete (invalidate) them when the underlying data is updated. When a popular key expires, many requests miss at once and all run the same query. Let one request rebuild it (a short lock), and add random jitter to TTLs so keys filled together do not expire together.
- **Write-through vs write-back:** write-through updates the cache and database together, which is safe but slower. Write-back writes to the cache first and saves to the database later, which is faster but can lose data if the cache crashes.

## Real world

Redis and Memcached are the most common caches in front of databases. Valkey, the Linux Foundation fork started when Redis changed its licence in 2024, is a drop-in alternative; Redis 8 later added the AGPLv3 as an option. Facebook described running Memcached at huge scale in its 2013 paper "Scaling Memcache at Facebook".

A classic failure: the cache goes down or restarts empty, every read suddenly hits the database at once, and the database falls over.

## Try it

1. Press play. Yellow **Request** packets reach the **APP SERVER**. Green **Cache hit (fast)** packets come back from the **CACHE (REDIS)**. Orange **Cache miss (slow)** packets go to the **DATABASE**, followed by a blue **Fill cache** packet. Watch **Cache hit rate** climb as **Items in cache** fills up.
2. Drag **Cache size** to 40 items. Over the next 20 seconds more requests turn green: **Cache hit rate** rises to about 80% and **Database reads / s** falls to about 1 or less. Drag it to 0 and every request goes to the database.
3. Turn off **Cache enabled**. Every request is orange, and **Database reads / s** rises to match **Traffic**.
4. Turn the cache back on. Click **CACHE (REDIS)** and press **Simulate failure**. All traffic falls through to the database, and **Database reads / s** matches **Traffic**, as if there were no cache. Press **Bring back online**.
5. Now fail the **DATABASE**. Misses flash red and **Failed reads** appears. Popular items the cache still holds come back green. A cache that has only just come back holds nothing yet, and then every read fails. Press **Reset** when you are done.

## Sources

- [Nishtala et al., Scaling Memcache at Facebook (NSDI 2013)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala): billions of requests per second, trillions of items; users consume an order of magnitude more content than they create; a demand-filled look-aside cache; delete on write, because deletes are idempotent; 521 distinct items for a popular page; hundreds of memcached servers per cluster; gets over UDP bypassing mcrouter, about 20% lower latency; sets and deletes over TCP through mcrouter on the web server's machine
- [Facebook Engineering, Introducing mcrouter (15 September 2014)](https://engineering.fb.com/2014/09/15/web/introducing-mcrouter-a-memcached-protocol-router-for-scaling-memcached-deployments/): at peak, close to 5 billion requests per second
- [Linux Foundation, Valkey announcement (28 March 2024)](https://www.linuxfoundation.org/press/linux-foundation-launches-open-source-valkey-community) and [Redis, AGPLv3 (1 May 2025)](https://redis.io/blog/agplv3/): Valkey continues Redis 7.2.4 under BSD-3-Clause after Redis's licence change; Redis 8 adds the AGPLv3 as a licence option
- [Redis source, expire.c and evict.c](https://github.com/redis/redis/tree/unstable/src) and [Redis key eviction](https://redis.io/docs/latest/develop/reference/eviction/): active expiry at server.hz, usually 10 hertz, up to 20 keys per loop and 25% of CPU time; approximated LRU from 5 samples with a 16-entry eviction pool
