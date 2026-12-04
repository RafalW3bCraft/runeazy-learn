## Overview

A query that was fast in its first month can be slow a year later, although nobody changed it. The table grew. Without an **index**, a database answers "which orders belong to customer 7?" by reading every row of the table, so the time it takes grows with the table.

An index is a sorted structure the database keeps beside a table (see SQL and NoSQL databases). With the right one, the same question reads a handful of pages instead of the whole table, whether the table has ten thousand rows or ten million.

An index is not free: every write has to update it, and it takes disk and memory. So the skill is to find the slow query, see why it is slow, and add the one index it needs. In this lesson the database is **PostgreSQL** and the table is the shop's `orders`.

## How it works

- **Sequential scan:** with no index that fits the query, PostgreSQL reads the table from the first row to the last and keeps the rows that match. Its plans call this a `Seq Scan`. Ten times the rows means ten times the work.
- **Index:** `CREATE INDEX` builds a **B-tree** on a column: its values in sorted order, stored as a tree of small pages, each entry pointing at its row. Walking a few pages from the top of the tree finds any value among millions of rows.
- **EXPLAIN:** put `EXPLAIN` in front of a query and PostgreSQL shows its plan without running it. `EXPLAIN ANALYZE` runs the query too and reports what happened. `Seq Scan` with a large `Rows Removed by Filter` means it read everything, while `Index Scan` or `Bitmap Index Scan` means it used an index.
- **Slow-query log:** set `log_min_duration_statement = 200` and PostgreSQL writes every statement that takes 200 ms or longer to its log, with its duration. That log tells you which query to look at.
- **What an index costs:** every `INSERT`, and every `UPDATE` that cannot be done as a HOT update (one that changes no indexed column and fits on the same page), must also update each index on the table, and every index takes disk and memory. A table with many indexes is slow to write to.
- **Which columns:** index the columns that the app's real queries use in `WHERE`, `JOIN` and `ORDER BY`. An index on two columns (a **composite** index) is sorted by the first one, so `(customer_id, created_at)` finds one customer's orders and `(created_at, customer_id)` mostly cannot. A column with only a few different values, such as a true/false flag, rarely earns an index.
- **One slow query hurts everyone:** while a query runs it holds a connection and a processor. An app server has a small **pool** of connections, often 10, so a few slow queries can hold all of them, and fast queries then wait in line behind them.

## Real world

Hunting slow queries is routine work wherever a relational database is in use. PostgreSQL offers `EXPLAIN`, the slow-query log and the `pg_stat_statements` extension, which adds up the time spent on each kind of statement. MySQL has its own `EXPLAIN` and slow query log. The usual finding is the one in this lesson: a table that grew, and a query that reads all of it.

Indexes are changed with care. On a large table a build takes minutes or hours, so PostgreSQL has `CREATE INDEX CONCURRENTLY`, which does not block writes while it works. If it fails, it leaves an index marked `INVALID` that must be dropped and built again. Teams also look for indexes that are never used and drop them: the view `pg_stat_user_indexes` counts how often each index is scanned, and an unused index still costs every write. Practitioners reach for a few more shapes of index. A **partial** index (`WHERE status = 'shipped'`) holds only the rows a query wants. An **expression** index (`ON orders (lower(email))`) serves a query that wraps the column in a function. A **covering** index (`INCLUDE (total)`) lets an `Index Only Scan` answer without visiting the table. The planner chooses by its statistics, so a plan can go wrong when they are stale after a bulk load, until `ANALYZE` runs. And a `statement_timeout` puts a ceiling on how long any one query can hold a connection.

What happens when queries block each other is the subject of Transactions and locks.

## Try it

1. Press play and watch. Yellow **Page request (a read)** packets go from the **CUSTOMERS** and the **VISITORS** to the **APP SERVER**, which sends one query for each to the **DATABASE**. Customers open My orders, a read that finds the orders of one customer. There is no index on `customer_id`, so **Read plan** on the **DATABASE** says Seq Scan: every row. Nobody notices, because the table has 10 thousand rows: **Read time** is 2 ms and the answers come back green. All times here are a simple model, not measurements.
2. Set **Rows in the orders table** to **1 million**. **Read time** on the **DATABASE** goes from 2 ms to 200 ms: a hundred times the rows, a hundred times the work. **My orders page time** on the **CUSTOMERS** follows it, and their answers turn orange. Nobody else is hurt yet: **Product page time** on the **VISITORS** stays at 1 ms, **Connections busy** stays low and **Failed / s** on the **APP SERVER** stays at 0.
3. Now set **Rows in the orders table** to **10 million**. Each read takes 2000 ms and holds a connection all that time, so **Connections busy** on the **DATABASE** reaches 10 of 10 and **Waiting for a connection** on the **APP SERVER** climbs to about 20. A request that waits more than 2 seconds fails: red packets leave the app server and **Failed / s** starts counting. Look at the **VISITORS**: their own query still takes 1 ms, but **Product page time** climbs above 1000 ms, because it waits in the same line. At a third of this traffic the page would only be slow. It is the slow query and the traffic together that fill the pool.
4. Turn on **Index on customer_id**. **Read plan** on the **DATABASE** changes to Index Scan: a few pages, and **Read time** is 1 ms instead of 2000 ms, although the table is as big as before. **Connections busy** shows 0 or 1 of 10, **Waiting for a connection** is empty and **Failed / s** is 0. The price is on the same part: **Write time** goes from 2 ms to 3 ms, and **Indexes on disk** from 1 index (the primary key) to 2 indexes, 428 MB.
5. Drag **Extra indexes on the table** to 10. **Read time** on the **DATABASE** is 1 ms: the read uses one index and gains nothing from the others. But every new order must now update 12 indexes, so **Write time** climbs to 13 ms and **Indexes on disk** grows to 12 indexes, 2.6 GB. Indexes that no query uses are pure cost.

## Sources

- [Adding Database Indexes (GitLab Docs)](https://docs.gitlab.com/development/database/adding_database_indexes/): limit of 15 indexes per table; indexes updated on writes; add_concurrent_index required on populated tables (a non-concurrent build holds a write lock); post-deployment migrations run once a day on GitLab.com and should take under 20 minutes; prepare_async_index, postgres_async_indexes, weekend schedule `12 * * * 0,6`; autovacuum and deployments blocked by long builds; gitlab-housekeeper CleanupUnusedIndexes and pg_stat_user_indexes_idx_scan over 6 months; GitLab.com one of the largest installations
- [Understanding EXPLAIN plans (GitLab Docs)](https://docs.gitlab.com/development/database/understanding_explain_plans/): the users `twitter != ''` example: 1,271 ms Seq Scan removing 2,487,813 rows over 1.58 GB, 297 ms with an index, 19.8 ms and about 344 MB with a partial index; Joe Bot exec/explain/reset
- [Query performance guidelines (GitLab Docs)](https://docs.gitlab.com/development/database/query_performance/): 100 ms for a general query, not a hard limit
- [Database Lab and Postgres.ai (GitLab Docs)](https://docs.gitlab.com/development/database/database_lab/): a new production snapshot typically every 4 hours; developer clones
- [PostgreSQL 19: CREATE INDEX](https://www.postgresql.org/docs/current/sql-createindex.html): CONCURRENTLY does not lock out writes; a failed build leaves an INVALID index to drop and rebuild; partial, expression and INCLUDE indexes
- [PostgreSQL 19: 11.3. Multicolumn Indexes](https://www.postgresql.org/docs/current/indexes-multicolumn.html): leading-column rule; with many distinct leading values the planner mostly prefers a sequential scan; skip scan
- [PostgreSQL 19: 66.7. Heap-Only Tuples (HOT)](https://www.postgresql.org/docs/current/storage-hot.html): HOT updates change no indexed column and fit on the same page, so need no new index entries
- [PostgreSQL 19: 19.8. Error Reporting and Logging](https://www.postgresql.org/docs/current/runtime-config-logging.html): log_min_duration_statement logs statements that ran at least the given time, in milliseconds, default -1
- [node-postgres pg-pool/index.js](https://github.com/brianc/node-postgres/blob/master/packages/pg-pool/index.js): `max` defaults to 10; `_idle` and `_pendingQueue`; connectionTimeoutMillis
- [postgres/src/backend/nodes/tidbitmap.c](https://github.com/postgres/postgres/blob/master/src/backend/nodes/tidbitmap.c): lossy chunks of BLCKSZ/32 pages (256 with 8 kB pages), tbm_lossify aims for half of maxentries, pages delivered in numerical order
