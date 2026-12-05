## Overview

Azure Cache for Redis is Microsoft's managed Redis service. When a cache is full, two settings decide what happens next: how much memory is held back from data, and which keys the server may evict to make room. Here an application wants to keep 50 GB in a 53 GB cache, the size Microsoft uses in its own example. You choose maxmemory-reserved, the maxmemory policy and the share of keys written with a TTL, and watch whether the extra data is evicted or refused. The workload is this example's; the defaults, ranges and policies are the documented ones. Microsoft has announced the retirement of Azure Cache for Redis: Basic, Standard and Premium caches retire on September 30, 2028, and Enterprise and Enterprise Flash caches on March 31, 2027, and Microsoft recommends moving to Azure Managed Redis now.

## How it works

- **Two reservations come off the top:** maxmemory-reserved holds memory for noncache operations such as replication during failover, and maxfragmentationmemory-reserved holds memory for fragmentation. Each defaults to 10% of maxmemory and can be set from 10% to 60%. In a 53 GB cache the defaults leave 42.4 GB for data, the "approximately 42 GB" in Microsoft's example.
- **The default evicts only TTL keys:** the default maxmemory policy is volatile-lru: when memory is full, the server evicts the least recently used key among keys that have an expiration. Keys written without a TTL are never chosen.
- **No TTL means OOM errors:** if no key with a TTL is left to evict, the volatile policies behave like noeviction, and writes that need memory fail with an OOM error. With 10% of keys on a TTL, this model evicts 5 GB and refuses the other 2.6 GB of writes.
- **Expirations are the first fix:** Microsoft recommends setting an expiration on keys so they leave before memory pressure, with EXPIRE or the TTL options of SET. With 30% of keys on a TTL there is 15 GB to evict, enough for the 7.6 GB over the limit.
- **Allkeys LRU trades errors for keys:** allkeys-lru lets any key be evicted, so writes never fail for memory. The price is that keys the application meant to keep, such as sessions written without a TTL, can be evicted instead.
- **Azure Managed Redis replaces it:** Azure Cache for Redis runs on a fork of open-source Redis; Azure Managed Redis runs on Redis Enterprise software and is clustered by default. Existing Basic, Standard and Premium caches stay available until September 30, 2028 and are disabled from October 1, 2028.

## Try it

1. Press play at the defaults: maxmemory-reserved 10%, volatile-lru, 10% of keys with a TTL. **Data refused** reads 2.6 GB and **Evicted** 5 GB.
2. Set **Keys with a TTL** to 30%. **Data refused** reads 0 GB and **Evicted** 7.6 GB.
3. Set **maxmemory-reserved** to 30%. **Data limit** reads 31.8 GB and **Data refused** 3.2 GB.
4. Set **Maxmemory policy** to allkeys-lru. **Data refused** reads 0 GB, but **No-TTL data evicted** reads 12.74 GB.

## Sources

- [Best practices for memory management (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/cache-best-practices-memory-management): default policy volatile-lru, only keys with a TTL are eligible for eviction and none are evicted if no key has one; consider allkeys-lru; set expirations; maxmemory-reserved and maxfragmentationmemory-reserved default to about 10% each and range from 10% to 60%; a 53 GB cache at the minimums has about 42 GB; reservations scale with the cache
- [How to configure Azure Cache for Redis (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/cache-configure): the list of eviction policies, noeviction returns an error on inserts, maxmemory is the cache size, maxmemory-samples 3, and the CONFIG command is disabled
- [Frequently asked questions (FAQ) on the retirement of Azure Cache for Redis (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/retirement-faq): Basic, Standard and Premium retire on September 30, 2028; Enterprise and Enterprise Flash on March 31, 2027; move to Azure Managed Redis now
- [Key eviction (Redis docs)](https://redis.io/docs/latest/develop/reference/eviction/): the volatile policies behave like noeviction if no keys have an expiration; noeviction returns an error on commands that cache new data
- [Troubleshoot latency and timeouts (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/cache-troubleshoot-timeouts): memory pressure, fragmentation when used_memory_rss is over 1.5 times used_memory, and the advice to set reservations, expirations and alerts
- [Monitoring data reference for Azure Cache for Redis (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/monitor-cache-reference): Used Memory, Used Memory Percentage, Used Memory RSS and Evicted Keys metrics, and the error types the Errors metric reports
- [Troubleshoot data loss (Azure Cache for Redis, Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-cache-for-redis/cache-troubleshoot-data-loss): keys leave only by expiration, eviction or deletion; evicted_keys and expired_keys in INFO
