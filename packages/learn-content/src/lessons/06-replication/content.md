## Overview

**Replication** means keeping copies of the same database on several machines. One machine takes the writes, and the others keep copies that follow along.

It matters for two reasons. If one machine dies, the data still exists elsewhere. And most apps read far more than they write, so spreading reads across copies lets you serve a lot more traffic.

## How it works

- **Primary and replicas:** one node (the primary, or leader) accepts all writes. It streams each change to replicas (followers), which serve reads only.
- **Sync vs async:** with synchronous replication, the primary waits for a replica to confirm before acknowledging the write. It is safer but slower. Asynchronous replication acknowledges right away, so it is fast, but a crash can lose the latest writes.
- **Replication lag and read-your-writes:** async replicas apply changes a moment late, so a read can return stale data. A common fix is to send a user's reads to the primary for a short time after they write. A replica that falls behind needs the primary's old log entries to catch up. In PostgreSQL a replication slot keeps them for it, so a dead replica with a slot can fill the primary's disk; cap it with `max_slot_wal_keep_size`.
- **Failover:** if the primary dies, a replica is promoted to become the new primary. Done badly, this can lose recent writes or end with two nodes both acting as primary (split brain).
- **Multi-leader:** some setups let several nodes accept writes, for example one per region. That helps write latency but brings conflicts that must be resolved.

## Real world

PostgreSQL and MySQL both support streaming replication with read replicas, and managed services like Amazon RDS let you add read replicas with a few clicks. A typical web app sends writes to the primary and points read-heavy pages at the replicas.

MySQL and PostgreSQL replicate asynchronously by default, and both can be configured for semi-synchronous or synchronous replication when losing a write is not acceptable.

## Try it

1. Watch the default traffic. Pink **Write** packets go to **PRIMARY**, then blue **Replication** packets flow to **REPLICA 1** and **REPLICA 2**. Yellow **Read** packets go to the replicas and come back green (**Fresh data**) or orange (**Stale data**).
2. Drag **Replication lag** to 3s and **Share of writes** up to 50%. More reads come back orange, and **Stale reads** and **Behind by** on each replica both climb. Drag lag back to 0s and they drop.
3. Turn off **Send reads to replicas**. Every read now goes to the primary: **Reads served by replicas** falls to 0% and **Primary load / s** jumps.
4. Turn it back on. Click **REPLICA 1** and press **Simulate failure**. Reads keep flowing, now all from **REPLICA 2**.
5. Click **REPLICA 1** and press **Bring back online**. Click **PRIMARY** and press **Simulate failure**. Writes turn red and **Failed writes** starts counting, while reads still work from the replicas. This scene has no automatic failover, so nothing is promoted. Press **Reset** to bring everything back.

## Sources

- [GitHub, Upgrading GitHub.com to MySQL 8.0 (7 December 2023)](https://github.blog/engineering/infrastructure/upgrading-github-com-to-mysql-8-0/): 1,200+ MySQL hosts, 300+ TB, 5.5 million queries per second, 50+ clusters, each a primary plus replicas
- [GitHub, MySQL High Availability at GitHub (2018, updated 2020)](https://github.blog/engineering/infrastructure/mysql-high-availability-at-github/): GLB on HAProxy with a one-server writer pool; semi-synchronous replication to local replicas with a 500 ms timeout; orchestrator, Consul and consul-template; 10 to 13 seconds of outage in most cases; old-primary connections terminated; lossless failover expected, not strictly enforced; no false positives observed
- [GitHub, Context-aware MySQL pools via HAProxy (17 August 2016)](https://github.blog/engineering/infrastructure/context-aware-mysql-pools-via-haproxy/): reads routed to replicas; lagging replicas leave the pool; lag typically does not exceed 1 second
- [PostgreSQL docs: replication settings](https://www.postgresql.org/docs/current/runtime-config-replication.html) and [pg_stat_replication](https://www.postgresql.org/docs/current/monitoring-stats.html): asynchronous unless synchronous_standby_names is set; max_slot_wal_keep_size -1 (unlimited) by default; wal_receiver_status_interval 10 seconds; sent, write, flush and replay positions; the cancel warning in syncrep.c
- [MySQL 8.4 Reference Manual, Replication](https://dev.mysql.com/doc/refman/8.4/en/replication.html): replication is asynchronous by default
