## Overview

A read replica can absorb eligible reads while the primary handles writes. Its useful consistency is determined by how much committed history it has applied, not just whether the connection succeeds. Route reads according to the freshness the feature requires.

## How it works

- **Mechanism:** Asynchronous replay allows the primary to acknowledge a commit before a standby applies it. A user reading the standby immediately afterward may miss their own write. A primary read, session routing policy or waiting for a known replay position can address a specific freshness requirement, each with different costs.
- **Worked example:** The primary has twelve committed records and the replica has replayed four. A read from that replica sees only its applied prefix. Routing to the primary or waiting for the needed replay position can satisfy the illustrated read-after-write requirement.
- **Operational decisions:** Classify reads before sending them to replicas: historical reports differ from account confirmations. Monitor replay positions and recovery conflicts, and define behavior when lag exceeds the acceptable bound. A replica is not an independent backup against every logical deletion, because it normally replays that deletion too.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Routing to the primary or waiting for the needed replay position can satisfy the illustrated read-after-write requirement. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT pg_is_in_recovery(), pg_last_wal_replay_lsn();
-- Compare replay progress with a recorded primary WAL position.
```

## Try it

1. Press play at the defaults. With Replica applied through record = 4, Read from the replica = On, the Visible committed records reading is 4.
2. Read from the primary. With Replica applied through record = 4, Read from the replica = Off, the Visible committed records reading is 12.
3. Apply the replica through record twelve. With Replica applied through record = 12, Read from the replica = On, the Visible committed records reading is 12.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Routing to the primary or waiting for the needed replay position can satisfy the illustrated read-after-write requirement. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 26.2. Log-Shipping Standby Servers](https://www.postgresql.org/docs/17/warm-standby.html)
