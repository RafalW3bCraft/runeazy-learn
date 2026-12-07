## Overview

A provider can sell Valkey as a serverless cache, with no node to choose, and bill each customer for what the cache uses. Amazon ElastiCache Serverless for Valkey meters two things: data stored, in GB-hours, and requests, in ElastiCache Processing Units (ECPUs). Here one application's cache runs either that way or as a node-based cluster of cache.r7g.large shards, each a primary and a replica. You choose the request type, the request rate and the data stored. The rates are the US East (N. Virginia) ones AWS uses in its own pricing examples, read on 7 December 2026; the steady, all-hour workload is this example's.

## How it works

- **Requests are metered in ECPUs:** a simple read or write such as GET or SET takes 1 ECPU for each KB it transfers, and a request under 1 KB still takes 1. A GET of 500 bytes is 1 ECPU, a GET that transfers 3.2 KB is 3.2. At 15000 small GETs a second that is 54 million ECPUs an hour, 0.124 USD at 0.0023 USD per million.
- **Heavy commands count the larger dimension:** a command that needs more vCPU time than a GET or SET is charged by that multiple, and when both dimensions are above the baseline the higher one counts, not the sum. SORT with 3 times the vCPU time and 2 KiB transferred is 3 ECPUs; ZADD with twice the vCPU time and 3 KiB is also 3. Valkey's own command pages show why commands differ: GET is O(1), SORT O(N+M*log(M)). The multiples here are AWS's examples; a real workload has its own.
- **Data stored is an hourly average:** ElastiCache samples the data stored several times a minute and bills the hourly average in GB-hours, 0.084 USD each. The CloudWatch metric BytesUsedForCache reports the same bytes, search indexes included. This model keeps the data steady, so 1 GB for the hour is 1 GB-hour; AWS's own example of 10 GB that grows to 100 GB for two hours a day averages 17.5 GB-hours.
- **Every cache pays for 100 MB:** each ElastiCache Serverless for Valkey cache is metered for at least 100 MB of data, against 1 GB for Redis OSS and Memcached. A 50 MB cache is billed as 0.1 GB-hours, 0.0084 USD an hour, about 6.1 USD over a 730-hour month. That is the floor of a Valkey serverless bill before any request.
- **Nodes cost the same busy or idle:** a node-based cluster is billed per node-hour from launch to termination, a partial hour as a full one, whatever the load. A cache.r7g.large has 13.07 GiB; less the default 25% reserve, 9.80 GiB holds data. One shard, a primary and a replica, costs 2 x 0.1752 = 0.350 USD an hour. With small GETs and 1 GB stored, serverless costs the same at 32174 requests a second. This model assumes the nodes keep up with every rate offered.
- **A GB-hour costs more than node memory:** a GB-hour costs 0.084 USD, while 0.350 USD an hour buys a shard that holds 9.80 GiB. Above about 4.17 GB stored the data alone costs more than one shard, at any request rate. 12 GB needs 2 shards, 0.701 USD an hour, while serverless pays 1.008 USD for storage before a single request is counted.

## Try it

1. Press play at the defaults: 15000 GETs of 500 bytes a second and 1 GB stored. **Serverless cost per hour** reads 0.208 USD/h against 0.350 for the node cluster, and **Break-even request rate** 32174 req/s.
2. Set **Request type** to GET, 3.2 KB. **ECPUs per request** reads 3.2 and **Serverless cost per hour** 0.481 USD/h: the nodes are now cheaper.
3. Set **Request type** to SORT, 2 KiB, 3x vCPU. **ECPUs per request** reads 3, the vCPU multiple, not 3 + 2, and **Break-even request rate** 10725 req/s.
4. Set **Data stored** to 12 GB. **Node shards needed** reads 2, **Storage charge** 1.008 USD/h, and **Break-even request rate** none: storage alone costs more.

## Sources

- [Amazon ElastiCache pricing (AWS)](https://aws.amazon.com/elasticache/pricing/): data stored billed in GB-hours from an hourly average of samples taken several times a minute; minimum 100 MB per Valkey serverless cache, 1 GB for Redis OSS and Memcached; 1 ECPU per KB transferred; vCPU multiples and the higher of the two dimensions (SORT and ZADD examples); 0.084 USD per GB-hour and 0.0023 USD per million ECPUs in the US East examples; cache.r7g.large at 0.1752 USD an hour in example 7; node-hours billed from launch to termination, partial hours as full hours
- [Scaling ElastiCache Serverless clusters (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/Scaling-serverless.html): maximum usage limits throttle requests or evict keys with a TTL; minimums for pre-scaling are billed even when unused; 30K ECPUs a second on an empty cache
- [Supported node types (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/CacheNodes.SupportedTypes.html): cache.r7g.large has 13.07 GiB of memory
- [Managing reserved memory for Valkey and Redis OSS (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/redis-memory-management.html): reserved-memory-percent defaults to 25%; maxmemory is the memory minus the reserve
- [Metrics and events for Valkey and Redis OSS serverless caches (Amazon ElastiCache User Guide)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/serverless-metrics-events-redis.html): BytesUsedForCache and ElastiCacheProcessingUnits in the AWS/ElastiCache namespace, dimension clusterId
- [SORT (Valkey documentation)](https://valkey.io/commands/sort/): time complexity O(N+M*log(M)); [GET (Valkey documentation)](https://valkey.io/commands/get/): O(1)
