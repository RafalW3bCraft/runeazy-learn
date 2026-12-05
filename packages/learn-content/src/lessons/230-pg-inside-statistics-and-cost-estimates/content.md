## Overview

The planner must estimate row counts before it sees the full result. PostgreSQL uses collected statistics to predict selectivity and compare execution strategies. Outdated or incomplete statistics can turn a locally cheap estimate into unexpectedly expensive execution.

## How it works

- **Mechanism:** ANALYZE samples data to collect information such as common values, distributions and distinct-count estimates. Correlated columns can require extended statistics because independent selectivity assumptions may be wrong. The experiment keeps actual selectivity separate from estimated selectivity so changing an estimate can change the chosen path without changing the data.
- **Worked example:** The table has 1000 rows. A sequential scan costs 1000 teaching units; the index path costs three setup units plus four per matching row. The planner chooses using the estimate while the actual-work counter uses the real match count.
- **Operational decisions:** Compare estimated and observed rows at the earliest divergence in a plan. Refresh statistics after substantial changes and consider a targeted statistics configuration for skewed data. More sampling does not repair every modeling error, and the teaching cost formula is intentionally simpler than PostgreSQL cost calculations.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
ANALYZE stock;
SELECT attname, n_distinct, most_common_vals FROM pg_stats WHERE tablename = 'stock';
```

## Try it

1. Press play at the defaults. With Actual matches = 5%, Estimated matches = 5%, An index is available = On, the Actual work units reading is 203.
2. Match half the rows while estimating one percent. With Actual matches = 50%, Estimated matches = 1%, An index is available = On, the Actual work units reading is 2003.
3. Refresh the estimate to fifty percent. With Actual matches = 50%, Estimated matches = 50%, An index is available = On, the Actual work units reading is 1000.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 14.2. Statistics Used by the Planner](https://www.postgresql.org/docs/17/planner-stats.html)
