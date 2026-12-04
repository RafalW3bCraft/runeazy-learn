## Overview

MVCC lets concurrent transactions reason about row versions through snapshots. A reader can continue seeing an older committed version while another transaction changes the row. Consistent visibility requires transaction status and the chosen isolation level, not simply the newest bytes on disk.

## How it works

- **Mechanism:** A snapshot describes which transactions are visible and which remain in progress. At Read Committed, successive commands can use different snapshots; Repeatable Read keeps a transaction snapshot with its own rules. The example has versions inserted by transactions two and eight and an explicit commit-state switch for transaction eight.
- **Worked example:** The old tuple was inserted by transaction two and replaced by transaction eight. The new version has xmin eight. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example.
- **Operational decisions:** Keep transactions short when possible and investigate old snapshots that delay cleanup. Reproduce isolation behavior with two sessions before relying on an assumption about repeated reads. The numeric cutoff is a teaching simplification: real snapshots include active transaction sets, command identifiers and transaction-status checks.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ;
SELECT qty FROM stock WHERE id = 1;
-- A concurrent session may commit an update before this second read.
SELECT qty FROM stock WHERE id = 1;
COMMIT;
```

## Try it

1. Press play at the defaults. With Snapshot transaction cutoff = 6, Updater transaction eight committed = On, the Visible version reading is 1.
2. Take a later snapshot after updater commit. With Snapshot transaction cutoff = 10, Updater transaction eight committed = On, the Visible version reading is 2.
3. Keep updater eight uncommitted in the later snapshot. With Snapshot transaction cutoff = 10, Updater transaction eight committed = Off, the Visible version reading is 1.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A snapshot cutoff of six sees version one; a later snapshot sees version two only when the updater is committed in this simplified visibility example. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [13.1. Introduction, Concurrency Control (PostgreSQL 17 docs)](https://www.postgresql.org/docs/17/mvcc-intro.html): each statement sees a snapshot of the data as it was some time ago; reading never blocks writing and writing never blocks reading
- [13.2. Transaction Isolation (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/transaction-iso.html): Read Committed takes a snapshot per query, so two SELECTs can differ; Repeatable Read keeps the snapshot from the first statement of the transaction
- [5.6. System Columns (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/ddl-system-columns.html): xmin is the inserting transaction of a row version, xmax the deleting one; each update creates a new row version; cmin/cmax hold command identifiers
- [9.28. System Information Functions and Operators (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/functions-info.html): a snapshot has xmin, xmax and the list of in-progress transactions (xip_list)
- [24.1. Routine Vacuuming (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/routine-vacuuming.html): UPDATE and DELETE leave the old row version, which must not be removed while still potentially visible to other transactions
