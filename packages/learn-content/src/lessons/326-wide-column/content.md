## Overview

A wide-column database stores rows grouped into partitions: the partition key decides which nodes hold a row, and clustering columns keep the rows inside a partition sorted. Apache Cassandra is the best-known open-source example. Here a sensor service writes readings into `iot.readings` with `PRIMARY KEY ((sensor_id, bucket), ts)`. Every reading for one sensor in one 4-hour bucket lands in one partition: 60 points an hour x 4 hours = 240 rows, stored on 3 replicas and read back in one request.

## How it works

- **The partition key places, the clustering key orders:** Cassandra hashes the partition key, here `('s-17', '2026-11-24T08')`, with the Murmur3Partitioner to a 64-bit token, and the nodes that own that token range hold the partition. Within it, rows are sorted by the clustering column `ts`, newest first because of `CLUSTERING ORDER BY (ts DESC)`. Reading the last hour is one seek and a sequential read, not a search.
- **A time bucket caps the partition:** Without the bucket, a sensor's partition would grow for ever. With it, rows per partition = points per hour x bucket hours: 60 x 4 = 240. Doubling the rate doubles every partition; shortening the bucket shrinks them but means a 24-hour panel reads more of them, 6 at 4-hour buckets. Cassandra's hard limit is 2 billion cells per partition, and the docs warn that performance problems usually arrive well before it.
- **A query must name the partition:** `SELECT ts, value FROM iot.readings WHERE sensor_id = 's-17' AND bucket = '2026-11-24T08'` goes to one partition on its replicas. `SELECT * FROM iot.readings WHERE value > 90` names no partition, so it would have to scan every node; Cassandra refuses it with InvalidRequest unless you add `ALLOW FILTERING`. Tables are designed from the queries, one table per access pattern.
- **Every write goes to every replica:** With replication factor 3, the coordinator sends each write to the 3 nodes that own the token, nodes 3, 4 and 5 of six for this partition, and answers the client once QUORUM, 2 of them, have acknowledged. A read at QUORUM asks one replica for the data and another for a digest, so a write and a read at QUORUM always overlap on at least one replica.

## Try it

1. Press play at the defaults: 60 points per hour, 4 bucket hours. Each reading is written to nodes 3, 4 and 5, the panel reads one bucket from one partition and the query on value alone is refused. **Rows per partition** reads 240.
2. Set **Points per hour** to 120 and keep **Bucket hours** at 4. **Rows per partition** reads 480, **Rows per day** reads 2,880 and **Partitions read** stays at 6.
3. Set **Bucket hours** to 1 and **Points per hour** to 60. **Rows per partition** reads 60 and **Partitions read** reads 24.

## Sources

- [Introduction | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/intro.html): query-driven data modelling, no joins, one table per query with denormalisation; the partition key spreads data over nodes and clustering keys sort rows within a partition
- [Evaluating and refining data models | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/data-modeling_refining.html): hard limit of 2 billion cells per partition with performance issues likely before it; estimating partition size; bucketing by adding a column to the partition key
- [Dynamo | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html): SimpleStrategy and NetworkTopologyStrategy; consistency levels; QUORUM is n/2 + 1; writes always sent to all replicas; W + R > RF overlap
- [Data Definition | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/ddl.html): a hash of the partition key places the partition; clustering order ascending unless CLUSTERING ORDER BY is set
- [Data Manipulation | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html): queries that would scan all partitions are rejected unless ALLOW FILTERING is given
- [cassandra.yaml file configuration | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html): Murmur3Partitioner is the default partitioner
- [Read repair | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/read_repair.html): one full data read plus digest reads; on mismatch the coordinator reads in full, returns the newest and repairs stale replicas
- [Hints | Apache Cassandra Documentation (5.0)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html): the coordinator stores hints for unavailable replicas and replays them when they return; max hint window 3 h by default
- [Apache Cassandra source: Murmur3Partitioner.java, StatementRestrictions.java, ExceptionCode.java (trunk, read 2026-12-04)](https://github.com/apache/cassandra): tokens from Long.MIN_VALUE to Long.MAX_VALUE; the ALLOW FILTERING error text; INVALID is protocol code 0x2200
