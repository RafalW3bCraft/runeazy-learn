## Overview

A distributed SQL database keeps the SQL interface and serializable transactions of a single server while spreading the data over many machines. CockroachDB, open source, is a widely used example: it splits every table into ranges of sorted keys, replicates each range with Raft and commits a transaction across ranges in one round of consensus. Here a checkout runs `UPDATE stock SET qty = qty - 1 WHERE sku IN (7, 1042)`. Its rows sit in 2 ranges with 3 replicas each, so the commit appends 2 x 3 = 6 Raft entries before the client hears COMMIT.

## How it works

- **A table is split into ranges:** CockroachDB stores rows in one sorted key space and cuts it into ranges, 512 MiB at most by default, splitting automatically or where you ask with `ALTER TABLE stock SPLIT AT VALUES (1000), (2000), (3000)`. Sku 7 lives in range 1 and sku 1042 in range 2. `SHOW RANGES FROM TABLE stock` lists them and their leaseholders.
- **Every range is a Raft group:** each range has 3 replicas by default (`num_replicas = 3`). One replica holds the lease: it serves reads and proposes writes, and an entry is committed once a quorum, 3 // 2 + 1 = 2, has it in its log. A replication factor of 5 survives two failures, needs 3 for a quorum and appends 5 entries per write.
- **A commit is one round of consensus:** if every write falls in one range, the transaction commits in one phase (1PC) with no intents. Otherwise CockroachDB uses parallel commits: it writes an intent on every range and a STAGING transaction record on the first range at the same time, and the transaction is committed as soon as all of them are replicated. Raft appends on the commit path = ranges x replicas: 2 x 3 = 6. The intents are resolved after the client has its answer.
- **Conflicts surface as retries:** the default isolation is SERIALIZABLE. When two transactions conflict, for example two orders for the last unit of the same sku, one may be pushed or aborted, and the client receives SQLSTATE 40001 with `restart transaction` in the message. Applications retry such transactions; the CockroachDB docs show a retry loop for each driver.

## Try it

1. Press play at the defaults: 2 ranges written, replication factor 3. Each order writes an intent and a transaction record on range 1 and an intent on the other range in parallel, both leaseholders replicate to their followers, and one conflicting order is told to retry. **Raft appends** reads 6.
2. Set **Ranges written** to 1 and keep **Replication factor** at 3. **Raft appends** reads 3 and **Intents** reads 0.
3. Set **Replication factor** to 5 and **Ranges written** to 2. **Raft appends** reads 10 and **Quorum** reads 3.

## Sources

- [CockroachDB: architecture overview (ranges, leaseholders, Raft)](https://www.cockroachlabs.com/docs/stable/architecture/overview)
- [CockroachDB: transaction layer (intents, transaction records, parallel commits, 1PC)](https://www.cockroachlabs.com/docs/stable/architecture/transaction-layer)
- [CockroachDB: replication layer (Raft, num_replicas)](https://www.cockroachlabs.com/docs/stable/architecture/replication-layer)
- [CockroachDB: transaction retry error reference (40001)](https://www.cockroachlabs.com/docs/stable/transaction-retry-error-reference)
