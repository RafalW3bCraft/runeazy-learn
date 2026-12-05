## Overview

PostgreSQL never changes a row in place. An UPDATE writes a new row version stamped with its transaction ID as xmin, and marks the old version with the same ID as its xmax; each query then decides which version it may see from a snapshot of which transactions had finished when the snapshot was taken. Here a stock report reads one product's quantity twice inside a transaction while checkouts commit orders against it, and VACUUM runs before the report commits. You choose the report's isolation level, the number of orders and whether one more checkout is still open. The transaction IDs are this example's.

## How it works

- **An update writes a new version:** `UPDATE stock SET qty = qty - 1` leaves the old version in the table with xmax set to the updater's transaction ID and adds a new one with that ID as xmin. Three orders leave four versions of the one row.
- **A snapshot is xmin, xmax and a list:** a snapshot, shown as xmin:xmax:xip_list, says which transactions count as finished: every ID below xmin, none at or above xmax, and those in between unless listed as in progress. A version is visible if its inserting transaction committed and is finished for the snapshot, and its deleting transaction, if any, is not.
- **Read Committed takes a snapshot per statement:** the default level gives each statement a new snapshot, so the report's second SELECT sees all three committed orders and reads 497.
- **Repeatable Read keeps the first snapshot:** the snapshot taken at the transaction's first statement, 1000:1000:, serves every later statement, so the second SELECT still reads 500.
- **Uncommitted versions are invisible:** a checkout that has updated but not committed is still in progress for every other snapshot, so its new version is skipped and its xmax on the previous version does not count. The report never even gets a transaction ID: read-only transactions do not need one.
- **Old snapshots hold back VACUUM:** VACUUM removes a dead version only if its deleting transaction is older than the oldest xmin any session holds. The Repeatable Read report holds xmin 1000, so all three dead versions are dead but not yet removable; between Read Committed statements the report holds no snapshot and VACUUM removes them. Page pruning during normal reads uses the same limit.

## Try it

1. Press play at the defaults: Read Committed, 3 orders, no open checkout. The second read sees the orders and VACUUM removes the old versions. **Second read** reads 497, **Row versions** 4 and **Removed by VACUUM** 3.
2. Set **Report isolation** to REPEATABLE READ. The second read still uses the first snapshot, and VACUUM must keep the old versions. **Second read** reads 500, **Dead, not yet removable** 3 and **Removable cutoff** 1000.
3. Set **Report isolation** to READ COMMITTED and switch on **One more checkout still open**. A fifth version appears, but no other session can see it. **Second read** still reads 497 and **Row versions** 5.
4. Switch the open checkout off, set **Report isolation** to REPEATABLE READ and **Orders during the report** to 60. Every order adds a version VACUUM cannot remove while the report is open. **Dead, not yet removable** reads 60 and **Second read** 500.

## Sources

- [13.2. Transaction Isolation (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/transaction-iso.html): Read Committed is the default and a SELECT sees only data committed before the query began; Repeatable Read sees a snapshot as of the start of the first non-transaction-control statement; a Repeatable Read update of a concurrently changed row fails with could not serialize access due to concurrent update
- [5.6. System Columns (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/ddl-system-columns.html): xmin is the inserting transaction of a row version, xmax the deleting one or zero; each update of a row creates a new row version
- [9.28. System Information Functions and Operators (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/functions-info.html): pg_current_snapshot(); a snapshot's xmin, xmax and xip_list and what each means
- [67.1. Transactions and Identifiers (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/transaction-id.html): a transaction ID is assigned when a transaction first writes; every transaction has a virtual transaction ID
- [24.1. Routine Vacuuming (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/routine-vacuuming.html): old row versions must not be removed while still potentially visible to other transactions; find long-running transactions by age(backend_xid) or age(backend_xmin) in pg_stat_activity
- [heapam_visibility.c, procarray.c and snapmgr.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/access/heap/heapam_visibility.c): HeapTupleSatisfiesMVCC and hint bits; GetSnapshotData builds xmin, xmax and the in-progress list; under Repeatable Read the first snapshot stays registered until the transaction ends, while SnapshotResetXmin clears a session's xmin when it holds no snapshot
- [vacuumlazy.c and pruneheap.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/access/heap/vacuumlazy.c): the VACUUM VERBOSE lines tuples: removed, remain, dead but not yet removable and removable cutoff; a version being deleted by an open transaction counts as remaining, one being inserted is not counted
- [66.7. Heap-Only Tuples (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/storage-hot.html): old versions of an updated row can be removed during normal operation, including SELECTs
