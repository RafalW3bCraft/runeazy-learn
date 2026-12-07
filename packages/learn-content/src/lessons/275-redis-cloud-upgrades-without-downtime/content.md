## Overview

A provider upgrades a customer's Valkey shard, a primary and one replica on Valkey 8.1, to a 9.x release. It replaces the replica with a 9.x node, fails over to it with CLUSTER FAILOVER and retires the old primary, so writes pause for a few seconds at most. The hard part is the way back: rolling back means a fresh 8.1 node that full-syncs from the new 9.x primary and is then promoted. You choose the target release, whether that 8.1 node relaxes its RDB version check, and whether the application starts writing hash field TTLs after the switch. The 500 writes a second and the 10 minutes before deciding to roll back are this example's numbers.

## How it works

- **Replicas go first:** the Valkey administration guide's way to upgrade under Sentinel or Cluster is one replica after the other, then a manual failover to an upgraded replica, then the last node. A new 9.x replica full-syncs from the 8.1 primary, and that snapshot is RDB 11, a format every newer Valkey loads. In this example nodes are replaced rather than restarted, so every node that joins needs a full sync.
- **A manual failover loses nothing:** CLUSTER FAILOVER, sent to the upgraded replica, makes the primary stop serving clients, waits until the replica's replication offset matches, and only then switches roles, so no acknowledged write is lost. The primary pauses for at most twice cluster-manual-failover-timeout, 5000 ms by default: the **Write pause, worst case** of 10 s.
- **Each version has an RDB format:** a full sync is always an RDB snapshot. RDB 11 is the last open-source Redis format, used by Valkey 7.x and 8.x; Valkey 9.0 jumped to RDB 80, leaving 12 to 79 to Redis. An 8.1 node loading a newer version refuses it with Can't handle RDB format version 80, discards the half-loaded data, and the rollback standby never gets in sync.
- **Relaxed loading is best effort:** rdb-version-check relaxed, which 8.1 already has, lets a node try a newer RDB. valkey.conf calls this best effort: loading is aborted if unknown information is encountered. A 9.0 snapshot of strings, lists and plain hashes loads; anything 8.1 has no type for stops it. The setting can be changed at runtime with CONFIG SET.
- **The primary can send the old format:** an 8.1 replica tells its primary its release with REPLCONF version. A 9.0 primary ignores it and sends RDB 80. From 9.1 the primary looks it up and sends the highest RDB version the replica understands, RDB 11 to an 8.x node, so the rollback standby syncs even with the strict default. Only a replica that accepts EOF-marked, streamed transfers gets the older format, and 8.1 does.
- **New data closes the way back:** Valkey 9.0 added hash field expiration (HSETEX ... EX), stored as RDB type 22. 8.1 aborts on Unknown RDB encoding type 22, and a 9.1 primary cannot write such a hash into RDB 11 at all. Once the application uses it, no 8.1 copy can be built, and rolling back means restoring the backup taken before the switch: 500 writes a second for 10 minutes, 300000 writes lost here.

## Try it

1. Press play at the defaults: Valkey 9.0, the strict RDB check, no field TTLs. **8.1 full sync** reads failed: RDB 80 refused and **Writes lost on rollback** 300000.
2. Switch on **Relaxed RDB check on 8.1**. The 8.1 node accepts the newer format. **8.1 full sync** reads loaded, best effort and **Writes lost on rollback** 0.
3. Switch on **Hash field TTLs after switch**. The snapshot now holds type 22. **8.1 full sync** reads failed: unknown type 22 and **Writes lost on rollback** 300000.
4. Set **Target version** to Valkey 9.1. **RDB version sent** reads 11, but **8.1 full sync** reads failed: primary refused, because RDB 11 cannot hold a field TTL.

## Sources

- [Administration (Valkey docs)](https://valkey.io/topics/admin/): upgrading or restarting without downtime; with Sentinel or Cluster, upgrade one replica after the other, fail over manually to an upgraded replica, then upgrade the last node
- [CLUSTER FAILOVER (Valkey docs)](https://valkey.io/commands/cluster-failover/): the primary stops processing queries, the replica waits for the replication offset to match, then fails over without any window for data loss; Manual failover timed out
- [Replication (Valkey docs)](https://valkey.io/topics/replication/): a full synchronization is always an RDB snapshot; a replica that needs an older RDB version is served by a separate save over a diskless transfer
- [Migration from Redis to Valkey (Valkey docs)](https://valkey.io/topics/migration/): Valkey reads and writes RDB files compatible with Redis OSS 7.2; Redis CE 7.4 and later are not compatible
- [HSETEX (Valkey docs)](https://valkey.io/commands/hsetex/): sets hash fields with an expiration time, since 9.0.0
- [src/rdb.h and src/rdb.c (valkey-io/valkey 8.1 and 9.0)](https://github.com/valkey-io/valkey/blob/9.0/src/rdb.h): RDB 11 for Valkey 7.x and 8.x, RDB 80 from 9.0 with the VALKEY magic, 12 to 79 reserved; RDB_TYPE_HASH_2 (22); Can't handle RDB format version; Unknown RDB encoding type
- [src/replication.c (valkey-io/valkey 9.1)](https://github.com/valkey-io/valkey/blob/9.1/src/replication.c): replicaRdbVersion picks RDB 11 for a replica that reported a version before 9.0 through REPLCONF version
- [valkey.conf (valkey-io/valkey 9.0)](https://github.com/valkey-io/valkey/blob/9.0/valkey.conf): rdb-version-check strict or relaxed, best effort, also applies to replication; cluster-manual-failover-timeout 5000
- [Upgrading engine versions including cross engine upgrades (Amazon ElastiCache docs)](https://docs.aws.amazon.com/AmazonElastiCache/latest/dg/VersionManagement.HowTo.html): reads stay available, writes stop during a failover of a few seconds; rollback only from Valkey 7.2 to Redis OSS 7.1
