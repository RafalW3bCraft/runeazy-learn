## Overview

Write-ahead logging records changes before the affected data pages may be persisted. Checkpoints establish a recovery starting point and arrange for dirty data to reach storage. Together they separate ordinary buffer updates from the work needed after a crash.

## How it works

- **Mechanism:** The WAL-before-data rule prevents a data page from reaching durable storage ahead of the log needed to recover it. Commit durability depends on configuration and the durable WAL boundary. A checkpoint reduces the history recovery needs to inspect, but it does not make all future updates immediately durable.
- **Worked example:** The example has durable WAL through position twelve and a checkpoint redo position of four. Eight logical records remain to replay. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees.
- **Operational decisions:** Watch WAL generation, checkpoint pacing and storage latency together. Forcing frequent checkpoints can increase write pressure and full-page image volume. The model counts logical records after a checkpoint position rather than bytes, page images or actual redo time, and it assumes the illustrated WAL prefix is durable.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SHOW synchronous_commit;
SHOW checkpoint_timeout;
SELECT pg_current_wal_lsn();
```

## Try it

1. Press play at the defaults. With Checkpoint redo position = 4, Durable WAL position = 12, the Redo records reading is 8.
2. Advance the checkpoint position to ten. With Checkpoint redo position = 10, Durable WAL position = 12, the Redo records reading is 2.
3. Keep the earlier checkpoint and extend durable WAL to sixteen. With Checkpoint redo position = 4, Durable WAL position = 16, the Redo records reading is 12.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Advancing the checkpoint reduces that range; records beyond the durable prefix are outside recovery guarantees. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 28.3. Write-Ahead Logging (WAL)](https://www.postgresql.org/docs/17/wal-intro.html)
