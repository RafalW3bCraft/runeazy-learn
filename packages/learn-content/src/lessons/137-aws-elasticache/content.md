## Overview

Amazon ElastiCache runs Valkey, Redis OSS or Memcached for you, as a serverless cache or as a cluster of nodes whose type you choose. On a node running Valkey or Redis OSS, not all of the node's memory is for your data: ElastiCache reserves part of it, and the engine evicts keys when the data reaches what is left. Here a web shop wants to keep 6 GiB of rendered product pages in one primary node with a read replica, every item with a TTL. You choose the node type, the reserved memory percent, and how much of the stored data the application rewrites while a background save runs. The model runs the save on the primary and counts only the memory that those writes copy, not replica buffers or fragmentation.

## How it works

- **The node type sets the memory:** each node type has a fixed amount of memory for the engine: cache.m7g.large has 6.38 GiB, cache.r7g.large 13.07 GiB and cache.r7g.xlarge 26.32 GiB. You cannot set maxmemory yourself.
- **A quarter is reserved by default:** the parameter reserved-memory-percent, which exists only in ElastiCache, is 25 by default. It sets memory aside for nondata uses: client output buffers on replicas, memory lost to fragmentation, and copy-on-write memory during a forked background save.
- **Maxmemory is what is left:** maxmemory equals the node's memory minus the reserve: 6.38 GiB less 25% is 4.79 GiB. When data reaches it, the engine evicts keys under maxmemory-policy, by default volatile-lru, which removes least recently used keys that have a TTL. Of the 6 GiB wanted, 1.21 GiB is evicted.
- **A forked save copies what is written:** a snapshot, a replica synchronisation and a replica promotion each run a background save. In a forked save, whatever the application writes meanwhile is kept in memory apart from the data. If everything is rewritten, the node needs twice the memory of its data.
- **Too little free memory means forkless:** when the free memory is not enough for a forked save, ElastiCache switches to a forkless save, which uses much less memory but can add client latency. This model keeps a save forked while the memory its writes would copy fits in the free memory; AWS does not publish its exact test. AWS says not to reduce the reserve: a lower one can cause data loss, especially during upgrades or other changes to the cluster.
- **More data needs a larger node:** to hold more, scale up instead of cutting the reserve. A cache.r7g.large keeps 9.80 GiB for data at the default 25%, so 6 GiB fits with 7.07 GiB free. On small and micro node types AWS suggests a larger reserve, 30% and 50%.

## Try it

1. Press play at the defaults: cache.m7g.large, 25% reserved. **Evicted** reads 1.21 GiB and **Maxmemory** 4.79 GiB.
2. Set **Reserved memory** to 0%. **Evicted** reads 0 GiB, but **Free memory** falls to 0.38 GiB and **Save method** reads forkless.
3. Set **Reserved memory** back to 25% and **Node type** to cache.r7g.large. **Maxmemory** reads 9.80 GiB, **Evicted** 0 GiB and **Save method** forked.
4. Set **Rewritten during a save** to 100%. **Copy-on-write need** reads 6 GiB, under the 7.07 GiB of **Free memory**, and the save stays forked.

## Sources

- [Managing reserved memory for Valkey and Redis OSS (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/redis-memory-management.html): each host type has an advertised memory; reserved-memory-percent sets part aside for client output buffers on replicas, fragmentation and copy-on-write; it defaults to 25% and should not be reduced; maxmemory is the advertised memory minus the reserve; 30% on small and 50% on micro instances; a forked save can double memory use, and ElastiCache switches to a forkless save when FreeableMemory is insufficient
- [Supported node types (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheNodes.SupportedTypes.html): memory of each node type in GiB, including cache.m7g.large 6.38, cache.r7g.large 13.07 and cache.r7g.xlarge 26.32
- [Engine specific parameters (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/ParameterGroups.Engine.html): reserved-memory-percent is specific to ElastiCache with default 25; maxmemory cannot be modified; maxmemory-policy defaults to volatile-lru, which evicts only keys with a TTL
- [Ensuring you have enough memory to make a Valkey or Redis OSS snapshot (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/BestPractices.BGSAVE.html): a background save runs for a snapshot, a replica synchronisation and a replica promotion; writes during the save go to memory apart from the data
- [Choosing your node size (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheNodes.SelectSize.html): write-heavy applications need more memory not used by data; in the worst case, all data rewritten, a node needs twice the memory of the data alone
- [Which Metrics Should I Monitor? (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheMetrics.WhichShouldIMonitor.html): FreeableMemory close to 0, or SwapUsage above FreeableMemory, indicates memory pressure; set an alarm on Evictions
- [Metrics for Valkey and Redis OSS (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheMetrics.Redis.html): Evictions counts keys evicted due to the maxmemory limit; DatabaseMemoryUsagePercentage is used_memory divided by maxmemory; SaveInProgress is 1 during a forked or forkless save
- [Snapshot and restore (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/backups.html): backups are written to Amazon S3; take backups from a read replica so the primary is not affected
- [Scaling replica nodes for Valkey or Redis OSS (Cluster Mode Disabled) (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/Scaling.RedisReplGrps.html): scaling up launches nodes of the new type and copies all data from the current primary
- [What is Amazon ElastiCache? (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/WhatIs.html): ElastiCache works with Valkey, Memcached and Redis OSS, as a serverless cache or a node-based cluster
- [Key eviction (Valkey docs)](https://valkey.io/topics/lru-cache/): volatile-lru removes least recently used keys with a TTL set, and behaves like noeviction when no key qualifies
