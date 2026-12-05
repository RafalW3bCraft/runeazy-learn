## Overview

The executor runs the chosen plan as cooperating nodes that produce rows. Scans obtain tuples, filters discard candidates, joins combine rows and aggregates maintain state. Reading the plan as a dataflow makes repeated work and memory pressure easier to explain.

## How it works

- **Mechanism:** Many executor nodes request rows from child nodes as needed, while sorts and hash-building phases may consume substantial input first. A nested loop can execute an inner path many times. The example illustrates scan work only; it does not execute joins or claim every node streams a single row immediately.
- **Worked example:** The table has 1000 rows. A sequential scan costs 1000 teaching units; the index path costs three setup units plus four per matching row. The planner chooses using the estimate while the actual-work counter uses the real match count.
- **Operational decisions:** Interpret actual rows together with loops, inspect sort and hash memory behavior, and look for unnecessary repeated scans. work_mem applies to operations and can multiply across nodes and sessions. Changing the executor workload requires observing actual plans rather than inferring performance from SQL syntax alone.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
EXPLAIN (ANALYZE, BUFFERS) SELECT qty, count(*) FROM stock GROUP BY qty;
```

## Try it

1. Press play at the defaults. With Actual matches = 5%, Estimated matches = 5%, An index is available = On, the Actual work units reading is 203.
2. Match half the rows while estimating one percent. With Actual matches = 50%, Estimated matches = 1%, An index is available = On, the Actual work units reading is 2003.
3. Refresh the estimate to fifty percent. With Actual matches = 50%, Estimated matches = 50%, An index is available = On, the Actual work units reading is 1000.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 50.6. Executor](https://www.postgresql.org/docs/17/executor.html)
