## Overview

**Sharding** splits one big database into several smaller ones, called shards. Each shard holds only part of the data, for example a slice of the users.

You shard when one machine can no longer hold all the data or handle all the writes. Replication copies the same data; sharding divides it. Most large systems use both.

## How it works

- **Shard key:** the field used to decide where a row lives, such as user ID. A good key spreads data and traffic evenly and keeps related data together, so most queries hit just one shard. A query without the shard key must ask every shard and merge the answers, and is as slow as the slowest shard. Joins and transactions across shards are no longer the database's job.
- **Hash vs range sharding:** hash sharding runs the key through a hash function, which spreads keys evenly. Range sharding puts key ranges on each shard (A to F, G to M...), which makes range queries easy but can pile new or popular keys onto one shard.
- **Hotspots:** if one key or range gets far more traffic than others, such as a celebrity account, its shard gets overloaded while the rest sit idle.
- **Why hash % N hurts:** with `hash(key) % N`, changing N from 3 to 4 changes the answer for most keys. Roughly three quarters of the data has to move.
- **Consistent hashing:** shards and keys are placed on a ring, and each key belongs to the next shard clockwise. Adding a shard only takes keys from its neighbours, about 1/N of the data. Virtual nodes (many points per shard on the ring) keep the split even.
- **Resharding cost:** moving data takes network and disk time while the system keeps serving traffic, so you want to move as little as possible.

## Real world

Amazon's Dynamo paper popularised consistent hashing with virtual nodes, and Apache Cassandra uses a token ring with virtual nodes in the same spirit. DynamoDB partitions tables by a hash of the partition key.

MongoDB supports both hashed and ranged shard keys and moves chunks of data between shards in the background. Vitess does the same for MySQL.

## Try it

1. Watch the traffic with **Choose shard by** set to **hash % N**. Each packet's colour shows its shard: yellow **Shard 1**, green **Shard 2**, blue **Shard 3**. Check **Requests / s** on each shard: the load is split fairly evenly.
2. Read **Users who would move** on the **APP / ROUTER**: the share of users whose shard changes if you add Shard 4. With hash % N it is around 75%.
3. Switch **Choose shard by** to **Consistent hashing**. The same number drops to around 25%, because only the users Shard 4 takes over from its neighbours would move.
4. Turn on **Add Shard 4**. Pink **Shard 4** packets start going to **SHARD 4 (NEW)**, and it gets a **Requests / s** number of its own.
5. Click **SHARD 2** and press **Simulate failure**. Its requests turn red and **Users who lost access** climbs. Sharding alone does not give redundancy; each shard needs replicas. Press **Bring back online** or **Reset**.
