## Overview

A distributed SQL database keeps the SQL interface and serializable transactions of a single server while spreading the data over many machines. CockroachDB, whose source code is public, is a widely used example: it splits every table into ranges of sorted keys, replicates each range with Raft and commits a transaction across ranges in one round of consensus. Here a checkout runs `UPDATE stock SET qty = qty - 1 WHERE sku IN (7, 1042)`. Its rows sit in 2 ranges with 3 replicas each, so the commit appends 2 x 3 = 6 Raft entries before the client hears COMMIT.

## How it works

- **A table is split into ranges:** CockroachDB stores rows in one sorted key space and cuts it into ranges, 512 MiB at most by default, splitting automatically or where you ask with `ALTER TABLE stock SPLIT AT VALUES (1000), (2000), (3000)`. Sku 7 lives in range 1 and sku 1042 in range 2. `SHOW RANGES FROM TABLE stock WITH DETAILS` lists them and their leaseholders.
- **Every range is a Raft group:** each range has 3 replicas by default (`num_replicas = 3`). One replica holds the lease: it serves reads and proposes writes, and an entry is committed once a quorum, 3 // 2 + 1 = 2, has it in its log. A replication factor of 5 survives two failures, needs 3 for a quorum and appends 5 entries per write.
- **A commit is one round of consensus:** if every write falls in one range, the transaction commits in one phase (1PC) with no intents. Otherwise CockroachDB uses parallel commits: it writes an intent on every range and a STAGING transaction record on the first range at the same time, and the transaction is committed as soon as all of them are replicated. Raft appends on the commit path = ranges x replicas: 2 x 3 = 6. The intents are resolved after the client has its answer.
- **Conflicts surface as retries:** the default isolation is SERIALIZABLE. When two transactions conflict, for example two orders for the last unit of the same sku, one may be pushed or aborted, and the client receives SQLSTATE 40001 with `restart transaction` in the message. Applications retry such transactions; the CockroachDB docs give client-side retry guidance for common drivers.

## Try it

1. Press play at the defaults: 2 ranges written, replication factor 3. Each order writes an intent and a transaction record on range 1 and an intent on the other range in parallel, both leaseholders replicate to their followers, and one conflicting order is told to retry. **Raft appends** reads 6.
2. Set **Ranges written** to 1 and keep **Replication factor** at 3. **Raft appends** reads 3 and **Intents** reads 0.
3. Set **Replication factor** to 5 and **Ranges written** to 2. **Raft appends** reads 10 and **Quorum** reads 3.

## Sources

- [Transaction Layer (CockroachDB docs v26.4)](https://docs.cockroachlabs.com/docs/stable/architecture/transaction-layer): write intents; transaction record in the range of the first key; PENDING, STAGING, COMMITTED, ABORTED; parallel commits cut commit latency from two rounds of consensus to one, with intents resolved asynchronously; 1-phase commit when all writes target one range; lock table; pushes, refreshes and aborts; SERIALIZABLE by default, READ COMMITTED available
- [Replication Layer (CockroachDB docs v26.4)](https://docs.cockroachlabs.com/docs/stable/architecture/replication-layer): a Raft group per range, committed at a quorum; (replication factor - 1)/2 failures tolerated; the leaseholder serves reads and proposes writes and is kept as the Raft leader
- [Replication Controls (CockroachDB docs v26.4)](https://docs.cockroachlabs.com/docs/stable/configure-replication-zones): range_max_bytes default 512 MiB; num_replicas default 3
- [SHOW RANGES (CockroachDB docs v26.4)](https://docs.cockroachlabs.com/docs/stable/show-ranges): lease_holder is only returned WITH DETAILS
- [Transaction Retry Error Reference (CockroachDB docs v26.4)](https://docs.cockroachlabs.com/docs/stable/transaction-retry-error-reference): retry errors use SQLSTATE 40001 and 'restart transaction'; client-side retry guidance per driver; READ COMMITTED retries statements itself
- [Parallel Commits: An atomic commit protocol for globally distributed transactions, Nathan VanBenschoten (2019-11-07)](https://www.cockroachlabs.com/blog/parallel-commits/): enabled by default in CockroachDB v19.2; one round of consensus instead of two
- [Evolving our self-hosted offering and license model, Spencer Kimball (2024-08-15)](https://www.cockroachlabs.com/blog/enterprise-license-announcement/): CockroachDB stays source-code available but is not described as open source
- [CockroachDB source: pkg/kv/kvserver/replica_write.go (master, read 2026-12-04)](https://github.com/cockroachdb/cockroach/blob/master/pkg/kv/kvserver/replica_write.go): a 1PC batch is executed as an atomic batch write and writes no intents
