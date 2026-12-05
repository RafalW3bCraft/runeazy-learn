## Overview

SQL text passes through several stages before PostgreSQL runs an execution plan. Parsing checks structure, analysis resolves names and types, rewriting transforms the query representation, and planning chooses an execution strategy. A valid query and a fast plan are separate achievements.

## How it works

- **Mechanism:** The parser and analyzer produce a typed query tree; the rewriter can expand views and rules. The planner explores feasible paths and estimates their costs using available statistics and configuration. This lab isolates the final choice between one sequential and one index path rather than pretending to parse arbitrary SQL.
- **Worked example:** The table has 1000 rows. A sequential scan costs 1000 teaching units; the index path costs three setup units plus four per matching row. The planner chooses using the estimate while the actual-work counter uses the real match count.
- **Operational decisions:** Diagnose an unknown-column error differently from a cardinality estimate problem. Inspect expanded view logic, parameter-sensitive predicates and available indexes when the resulting plan surprises you. Changing planner cost settings without measuring the underlying issue can shift other queries onto worse paths.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
EXPLAIN (VERBOSE, COSTS) SELECT id FROM stock WHERE qty = 5;
```

## Try it

1. Press play at the defaults. With Actual matches = 5%, Estimated matches = 5%, An index is available = On, the Actual work units reading is 203.
2. Match half the rows while estimating one percent. With Actual matches = 50%, Estimated matches = 1%, An index is available = On, the Actual work units reading is 2003.
3. Refresh the estimate to fifty percent. With Actual matches = 50%, Estimated matches = 50%, An index is available = On, the Actual work units reading is 1000.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The planner chooses using the estimate while the actual-work counter uses the real match count. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 50.1. The Path of a Query](https://www.postgresql.org/docs/17/query-path.html)
