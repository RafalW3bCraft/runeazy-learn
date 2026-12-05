## Overview

After an unclean shutdown PostgreSQL uses durable WAL to recover data pages to a consistent state. It does not recover acknowledged work from arbitrary memory that never reached the required durable boundary. Recovery depends on the storage stack honoring the persistence assumptions.

## How it works

- **Mechanism:** Recovery starts from the checkpoint redo position and processes the relevant durable WAL history. Redo must account for page state and record applicability rather than blindly adding every SQL operation twice. The lab represents this as a finite ordered record range to expose how checkpoint position changes replay work.
- **Worked example:** The example has durable WAL through position twelve and a checkpoint redo position of four. Eight logical records remain to replay. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees.
- **Operational decisions:** Exercise crash recovery on disposable systems and verify application invariants after restart. Understand the durability implications of fsync and synchronous_commit settings before changing them. Crash recovery repairs a physical state after interruption; it does not undo an authorized but mistaken DELETE that was already committed.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SHOW fsync;
SHOW full_page_writes;
SELECT pg_is_in_recovery();
```

## Try it

1. Press play at the defaults. With Checkpoint redo position = 4, Durable WAL position = 12, the Redo records reading is 8.
2. Advance the checkpoint position to ten. With Checkpoint redo position = 10, Durable WAL position = 12, the Redo records reading is 2.
3. Keep the earlier checkpoint and extend durable WAL to sixteen. With Checkpoint redo position = 4, Durable WAL position = 16, the Redo records reading is 12.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 28.1. Reliability](https://www.postgresql.org/docs/17/wal-reliability.html)
