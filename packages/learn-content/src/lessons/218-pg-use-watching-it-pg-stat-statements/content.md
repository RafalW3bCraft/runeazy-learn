## Overview

pg_stat_statements groups query activity so repeated work becomes visible. A query that looks fast in isolation can consume most database time when it runs thousands of times. The lesson compares total cost with cost per call.

## How it works

- **Mechanism:** Calls, total_exec_time, mean_exec_time, rows and buffer counters describe different aspects of a normalized statement. The highest mean time and highest total time need not identify the same query. The extension must be loaded and created, and its counters describe activity since their reset rather than an arbitrary dashboard window.
- **Worked example:** The short query takes one millisecond, the rare slow query runs ten times at 100 milliseconds, and a third query runs 100 times at 25 milliseconds. Ranking by total versus mean time identifies different optimization candidates.
- **Operational decisions:** Rank by total time to find large aggregate opportunities, then investigate execution plans and the application call pattern. Keep a reset timestamp and comparable windows. Parameter normalization and query identifiers affect grouping; avoid exposing sensitive query text indiscriminately. Slow calls can also be waiting for locks rather than spending all their time computing.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Ranking by total versus mean time identifies different optimization candidates. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT queryid, calls, total_exec_time, mean_exec_time FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;
```

## Try it

1. Press play at the defaults. With Calls of the short query = 10000, Rank by total execution time = On, the Top query total ms reading is 10000.
2. Reduce the short query to one hundred calls. With Calls of the short query = 100, Rank by total execution time = On, the Top query total ms reading is 2500.
3. Rank by mean time instead. With Calls of the short query = 10000, Rank by total execution time = Off, the Top query total ms reading is 1000.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Ranking by total versus mean time identifies different optimization candidates. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: F.30. pg_stat_statements — track statistics of SQL planning and execution](https://www.postgresql.org/docs/17/pgstatstatements.html)
