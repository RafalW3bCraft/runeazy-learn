## Overview

A provider runs a customer's Valkey primary with one replica, and a collector reads `INFO stats` from the primary every 60 seconds to draw a hit rate and to alarm when it falls below 80%. The counters it reads, `keyspace_hits` and `keyspace_misses`, are totals since the process started. Here the app's data outgrows `maxmemory` at minute 0 and the real hit rate falls from 95% to 60%. You choose whether the collector divides the totals as they are or the increase over the last minute, how long the node had run before the drop, and whether a failover happens at the drop. The workload (10000 GETs a second, 95% then 60% hits) is this example's.

## How it works

- **Every counter counts from the start:** `INFO` reports `keyspace_hits` and `keyspace_misses`, the successful and failed key lookups. In the Valkey source, `resetServerStats()` sets them to 0 when the server starts and on `CONFIG RESETSTAT`; lookups only ever add to them. Only read lookups count: a GET adds a hit or a miss, a SET adds neither. A hit rate is hits divided by hits plus misses, so it depends on which hits and misses you divide.
- **A ratio since start hides the drop:** after 24 hours at 95%, the counters hold 820800000 hits and 43200000 misses. Ten minutes at 60% add 3600000 hits and 2400000 misses, which barely move the totals: divided since start, the hit rate reads 94.8% while 40% of GETs miss. It drops below 80% only when the bad minutes outweigh the good ones, 1081 minutes, about 18 hours, after the drop.
- **Uptime decides the reading:** the same incident on a node started an hour before it reads 90.0% at minute 10 and alarms after 46 minutes; on one up for 72 hours, after 3241 minutes. A since-start ratio measures the node's history, so two caches with the same workload show different numbers. This model gives every minute before the drop the same 95%.
- **Deltas measure the last minute:** a collector that keeps the previous reading and divides only the increase, 360000 hits and 240000 misses in the last 60 s, reads 60.0% at the first sample after the drop and alarms after 1 minute, whatever the uptime. Amazon ElastiCache publishes CacheHits, CacheMisses and CacheHitRate per node, one sample for each 60 seconds.
- **A failover resets the counters:** after a failover the collector reads the promoted replica, whose counters are its own. In this example it served no reads, so its keyspace_hits counts only lookups since the failover. A since-start ratio then reads 60% by accident. A naive delta goes negative, which is why Prometheus' `rate()` treats a counter that went down as a reset, and why its docs say to take `rate()` per node before adding nodes together.
- **Evictions and expirations explain it:** a hit rate says that keys are missing, not why. `evicted_keys` counts keys removed because of the `maxmemory` limit and `expired_keys` keys whose TTL ran out. Here expirations stay at 30000 a minute, the 5% of misses before the drop, while evictions jump to 240000 a minute, one for every refill of a miss. In this model each refill evicts exactly one key; real evictions depend on key sizes and the policy.

## Try it

1. Press play at the defaults: counters since start, 24 hours of uptime, no failover. **Hit rate shown** reads 94.8% and **Alarm after** 1081 min.
2. Set **Uptime before the drop** to 1 h. The same drop now reads **Hit rate shown** 90% and **Alarm after** 46 min.
3. Set **Hit rate from** to Per-minute deltas. **Hit rate shown** reads 60%, the real rate, and **Alarm after** 1 min.
4. Switch on **Failover at the drop**. **keyspace_hits** falls to 3600000, **Counter resets seen** reads 1 and **Hit rate shown** stays 60%.

## Sources

- [INFO (Valkey command documentation)](https://valkey.io/commands/info/): keyspace_hits, keyspace_misses, evicted_keys (due to the maxmemory limit), expired_keys, uptime_in_seconds
- [CONFIG RESETSTAT (Valkey command documentation)](https://valkey.io/commands/config-resetstat/): resets the statistics INFO reports, including keyspace hits and misses and expired keys
- [src/server.c and src/db.c (Valkey 8.1 on GitHub)](https://github.com/valkey-io/valkey/blob/8.1/src/server.c): resetServerStats() zeroes the hit, miss, eviction and expiry counters and is also called from initServer() at startup; lookupKey counts hits and misses only for lookups that are not writes
- [Metrics for Valkey and Redis OSS (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheMetrics.Redis.html): metrics derived from INFO per cache node; CacheHits, CacheMisses, Evictions, Reclaimed; CacheHitRate = 100 * cache_hits / (cache_hits + cache_misses) and the 80 percent guidance
- [Choosing Metric Statistics and Periods (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheMetrics.ChoosingStatisticsAndPeriods.html): every sample covers 60 seconds for one cache node
- [Query functions (Prometheus documentation)](https://prometheus.io/docs/prometheus/latest/querying/functions/): rate() and increase() adjust for counter resets; take rate() first, then aggregate
