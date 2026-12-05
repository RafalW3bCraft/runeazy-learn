## Overview

Memorystore is Google Cloud's managed in-memory service for Redis and Valkey. In Memorystore for Redis you pick a service tier when you create an instance, and that choice decides what happens when the node behind it restarts. Here a shop caches 20,000 product pages in front of a database: 4,000 reads a second at the peak, 90% of them answered by the cache, and a database that can take 1,000 reads a second. You choose the tier, the event (a node failure, or maintenance with or without a maintenance window) and how often RDB snapshots are taken. The workload numbers are this example's; the behaviours and durations are the ones Google documents. Memorystore for Valkey and Memorystore for Redis Cluster ask the same question as a number of replicas per shard, from 0 to 5.

## How it works

- **The tier is chosen once:** the Basic Tier is one Redis node, which Google describes as an ephemeral cache with no replication and no automatic failover. The Standard Tier adds a replica in another zone. An instance cannot move from one tier to the other: you create a new instance and move the data with export and import.
- **A Basic restart starts cold:** when the single node of a Basic Tier instance fails and restarts, the cache comes back empty unless snapshots are on. Google recommends the tier for applications that can withstand a cold restart and a full cache flush. Here all 4,000 reads a second then reach a database built for 1,000.
- **Standard Tier fails over:** a Standard Tier instance replicates every change to its replica and fails over to it automatically when the primary fails. Google gives an average of 30 seconds unavailable for automated repairs and 15 seconds for maintenance events. The keys are still there and the IP address does not change.
- **Snapshots bound the loss:** RDB snapshots save the whole dataset every 1, 6, 12 or 24 hours, and a Basic Tier instance recovers from the most recent one whenever it restarts. Keys written since that snapshot are missing: at 500 changed keys an hour, up to 500 with hourly snapshots and 12,000 with daily ones.
- **Maintenance has a window:** maintenance makes a Basic Tier instance unavailable for typically 5 minutes, and a Standard Tier instance fail over for typically 15 seconds. A maintenance window, a day of the week and a start hour, puts it at a quiet time. Without one, maintenance can begin at any time.
- **Failover still drops connections:** a failover drops every connection to the primary endpoint, so clients must reconnect, and Google asks for retries with exponential backoff. Replication is asynchronous, so writes acknowledged just before a failure can be lost; the model counts none. Scaling an instance or upgrading its Redis version resets connections too, for a couple of minutes or less.

## Try it

1. Press play at the defaults: Basic Tier, a node failure, snapshots off. **Keys lost** reads 20000 and **Over capacity** 3000/s.
2. Set **Event** to Maintenance in window. **Keys lost** is still 20000, but **Over capacity** reads 0/s: at night only 800 reads a second arrive.
3. Set **Event** back to Node failure and **RDB snapshots** to Every hour. **Keys lost** reads 500 and **Database reads after** 490/s.
4. Set **Tier** to Standard Tier. **Unavailable** reads 30 s, **Keys lost** 0 and **Recovered from** replica.

## Sources

- [Redis tier capabilities (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/redis-tiers): the Basic Tier is one Redis node, an ephemeral cache without replication or automatic failover, for applications that can withstand a cold restart and full cache flush; the Standard Tier replicates across zones and fails over; an instance cannot change tier, so data moves by export and import
- [High availability for Memorystore for Redis (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/high-availability-for-memorystore-for-redis): asynchronous replication; automatic failover drops all connections to the primary endpoint; unavailable for an average of 30 seconds during automated repairs and 15 seconds for maintenance events; same IP address afterwards; acknowledged writes might be lost; retry with exponential backoff
- [About maintenance (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/about-maintenance): a Standard Tier failover typically lasts 15 seconds and a Basic Tier instance is unavailable for typically 5 minutes; a maintenance window is a day of the week and a start hour and lasts 1 hour; without one, maintenance can begin at any time
- [About RDB snapshots (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/about-rdb-snapshots): snapshot intervals of 1h, 6h, 12h and 24h; a Basic Tier instance recovers from the most recent snapshot whenever it restarts; a Standard Tier instance recovers from its replica first; worst-case loss is the interval since the last good snapshot plus the time to save the next
- [About scaling instances (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/about-scaling-instances): scaling an instance causes a short connection reset of a couple of minutes or less, and the IP address stays the same
- [About read replicas (Memorystore for Redis docs)](https://docs.cloud.google.com/memorystore/docs/redis/about-read-replicas): a Standard Tier instance can have 1 to 5 read replicas behind a read endpoint; instances of 5 GB or more
- [High availability and replicas (Memorystore for Valkey docs)](https://docs.cloud.google.com/memorystore/docs/valkey/ha-and-replicas): 0 to 5 replicas per shard, and at least 1 replica per shard for high availability
- [Memorystore for Redis Cluster overview (Memorystore for Redis Cluster docs)](https://docs.cloud.google.com/memorystore/docs/cluster/memorystore-for-redis-cluster-overview): each shard has one primary node and 0 to 5 replica nodes
