## Overview

Logical decoding turns WAL activity into a stream of logical changes for consumers. A replication slot records progress so a disconnected consumer can resume, while potentially retaining WAL and other resources. Reliable delivery requires consumer coordination as well as server-side decoding.

## How it works

- **Mechanism:** A logical slot tracks confirmed consumption and the earlier restart position required to reconstruct changes. Output plugins and publication settings determine the emitted representation. The example uses one consumer boundary as a simplified retention rule; real retained WAL depends on restart_lsn, other slots and server retention configuration.
- **Worked example:** A logical consumer has confirmed through record four while the example WAL end is twelve. Eight record units remain retained by this simplified consumer boundary. Production slot retention also depends on restart positions, other slots and server settings.
- **Operational decisions:** Monitor slot activity and retained bytes, set deliberate limits, and plan what happens when a slot becomes unusable. A consumer can receive changes again around a crash boundary, so downstream handling needs idempotency or transactional progress tracking. Replica identity influences how updates and deletes identify affected rows.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Production slot retention also depends on restart positions, other slots and server settings. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT slot_name, active, restart_lsn, confirmed_flush_lsn FROM pg_replication_slots;
```

## Try it

1. Press play at the defaults. With WAL end record = 12, Consumer confirmed record = 4, the Retained WAL records reading is 8.
2. Advance consumer confirmation through record twelve. With WAL end record = 12, Consumer confirmed record = 12, the Retained WAL records reading is 0.
3. Leave confirmation at four while WAL reaches sixteen. With WAL end record = 16, Consumer confirmed record = 4, the Retained WAL records reading is 12.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Production slot retention also depends on restart positions, other slots and server settings. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 47.2. Logical Decoding Concepts](https://www.postgresql.org/docs/17/logicaldecoding-explanation.html)
