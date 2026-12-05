## Overview

EXPLAIN exposes the plan selected for a query. It helps distinguish a bad cardinality estimate from expensive execution of an otherwise sensible plan. Read the tree, estimates, loops and buffers together instead of treating the word index as a guarantee of speed.

## How it works

- **Mechanism:** Each plan node has estimated work and row counts. EXPLAIN ANALYZE executes the statement and adds observed timing, rows and loop counts. Per-loop averages must be interpreted with loops, while parent times include child work. Cost units are planner estimates and are not milliseconds.
- **Worked example:** The table has 1000 rows. A sequential scan costs 1000 teaching units; the index path costs three setup units plus four per matching row. The planner chooses using the estimate while the actual-work counter uses the real match count.
- **Operational decisions:** Start with the first large estimated-versus-actual row mismatch. Then inspect filtering, repeated loops, spill evidence and buffer activity. Run ANALYZE after meaningful data changes and compare representative parameters. EXPLAIN ANALYZE on a write executes that write; use a safe test database or a carefully controlled transaction.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE customer_id = 42;
```

## Try it

1. Press play at the defaults. With Actual matches = 5%, Estimated matches = 5%, An index is available = On, the Actual work units reading is 203.
2. Match half the rows while estimating one percent. With Actual matches = 50%, Estimated matches = 1%, An index is available = On, the Actual work units reading is 2003.
3. Refresh the estimate to fifty percent. With Actual matches = 50%, Estimated matches = 50%, An index is available = On, the Actual work units reading is 1000.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 14.1. Using EXPLAIN](https://www.postgresql.org/docs/17/using-explain.html)
