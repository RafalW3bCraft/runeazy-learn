## Overview

Partitioning gives one logical table several physical children, often divided by time. It can make retention and bounded scans manageable. It does not automatically accelerate every query or distribute PostgreSQL across machines.

## How it works

- **Mechanism:** Partition bounds define which child can hold a row. The planner or executor can skip children when predicates can be related to those bounds. A query selecting one month can avoid eleven other monthly partitions; a predicate without usable bounds may still inspect all twelve.
- **Worked example:** The example has twelve monthly partitions. A compatible bound selecting one month scans one partition; an unprunable predicate visits all twelve. Selecting three months with compatible bounds visits three partitions.
- **Operational decisions:** Choose keys aligned with common filters and retention operations. Create future partitions before writes need them, verify pruning with EXPLAIN, and plan attachment and detachment locks. Unique constraints on a partitioned table have partition-key requirements. Avoid excessive tiny partitions that add planning and maintenance overhead.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Selecting three months with compatible bounds visits three partitions. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
CREATE TABLE events (occurred_at date NOT NULL, payload jsonb) PARTITION BY RANGE (occurred_at);
CREATE TABLE events_2026_11 PARTITION OF events FOR VALUES FROM ('2026-11-01') TO ('2026-12-01');
```

## Try it

1. Press play at the defaults. With Predicate supports partition pruning = On, Matching monthly partitions = 1, the Partitions scanned reading is 1.
2. Use a predicate that cannot prune this example. With Predicate supports partition pruning = Off, Matching monthly partitions = 1, the Partitions scanned reading is 12.
3. Match three monthly partitions with pruning. With Predicate supports partition pruning = On, Matching monthly partitions = 3, the Partitions scanned reading is 3.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Selecting three months with compatible bounds visits three partitions. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 5.12. Table Partitioning](https://www.postgresql.org/docs/17/ddl-partitioning.html)
