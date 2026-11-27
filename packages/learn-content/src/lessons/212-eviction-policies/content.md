## Overview

Redis used as a cache is given a memory limit, `maxmemory`, and a rule for what to do when a write would go over it, `maxmemory-policy`. `allkeys-lru` evicts the key used longest ago, `allkeys-lfu` the key used least often, and `noeviction`, the default, evicts nothing and refuses the write. Here a product API reads pages through Redis in front of PostgreSQL. Shoppers read three hot pages, a crawler then reads every page in the catalogue once, and shoppers come back. You choose the policy, how many pages fit and how long the crawl is. Valkey, the open-source fork of Redis, has the same settings.

## How it works

- **Full at maxmemory:** Redis checks memory before running a command that adds data. Over `maxmemory`, it evicts keys by the policy until it is back under the limit, and counts each one in `evicted_keys` in `INFO stats`. With three pages that fit, allkeys-lru evicts 11 keys in this run of 19 requests.
- **allkeys-lru:** evict the key whose last access is oldest. A key read three times and a key read once are equal; only the time of the last read counts. Cheap, and right whenever recent use predicts the next use.
- **A scan flushes LRU:** every one-use key enters as the most recent, so even a two-page crawl pushes hot keys out, and their misses on return push out the rest. allkeys-lru drops to 5 hits from 8 without the crawl, and a cache of five pages still scores 5: size only helps if it outgrows the crawl.
- **allkeys-lfu:** evict the key with the lowest access counter. Each crawler page arrives with a count of one and is the next to go, so the hot pages survive: 7 hits against LRU’s 5. Redis decays counters over time (`lfu-decay-time`) so yesterday’s hot key can leave.
- **noeviction refuses writes:** with no room, every SET fails with `OOM command not allowed when used memory > 'maxmemory'`. Reads still work, so this run scores 8 hits, but 8 writes fail and no new page can ever enter. It is the right policy when Redis is a database, not a cache.
- **Sampled, not exact:** Redis does not sort all keys. It samples `maxmemory-samples` keys, 5 by default, keeps the best candidates in a small pool and evicts the best one. The LFU counter is 8 bits and logarithmic, so it ranks keys roughly, not by exact count. This lesson’s cache holds 2 to 5 keys, so every key is sampled and the ranking is exact.

## Try it

1. Press play at the defaults: allkeys-lru, three pages fit, eight crawler keys. The crawler’s pages push the hot pages out, so shoppers miss when they return. **Cache hits** reads 5 and **Origin reads** 14.
2. Set **maxmemory-policy** to allkeys-lfu. Crawler pages evict each other and p:7 and p:12 survive. **Cache hits** reads 7 and **Hits after crawl** 4.
3. Set **maxmemory-policy** to allkeys-lru and **Crawler keys** to 0. Only the three hot pages are read and they all fit. **Cache hits** reads 8 and **Evictions** 0.
4. Keep allkeys-lru, set **Crawler keys** to 8 and **Pages that fit** to 5. Five slots are still fewer than eight crawler pages, so the hot pages go anyway. **Cache hits** reads 5 and **Evictions** 9.
5. Set **Pages that fit** to 3 and **maxmemory-policy** to noeviction. Every SET for a crawler page fails and the product API answers from PostgreSQL. **OOM errors** reads 8 and **Cache hits** 8.

## Sources

- [Redis: Key eviction](https://redis.io/docs/latest/develop/reference/eviction/)
- [Valkey: Key eviction](https://valkey.io/topics/lru-cache/)
- [Redis: OBJECT FREQ](https://redis.io/docs/latest/commands/object-freq/)
- [Redis: INFO](https://redis.io/docs/latest/commands/info/)
- [redis.conf, MEMORY MANAGEMENT section](https://github.com/redis/redis/blob/unstable/redis.conf)
