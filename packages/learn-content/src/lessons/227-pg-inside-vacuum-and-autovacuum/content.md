## Overview

Updates and deletes can leave row versions that are no longer useful to new transactions. VACUUM reclaims versions when no relevant snapshot can need them, updates visibility information and helps prevent transaction-ID wraparound. Autovacuum schedules this maintenance without manual intervention for every table.

## How it works

- **Mechanism:** A dead version is not immediately reclaimable merely because its deleting transaction committed. Old snapshots and replication-related retention can keep it needed. The example uses a conservative oldest-snapshot boundary and reclaims only committed deletion identifiers strictly older than that boundary.
- **Worked example:** Twelve dead versions have committed deletion identifiers one through twelve. This conservative example reclaims identifiers strictly below the oldest snapshot boundary. Boundary six permits five removals, while boundary fourteen permits all twelve.
- **Operational decisions:** Inspect dead tuple estimates, autovacuum progress, long-running transactions and retention sources before increasing maintenance frequency. Ordinary VACUUM usually makes space reusable within the relation rather than returning the whole file to the operating system. VACUUM FULL rewrites the table and has a different locking and space profile.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Boundary six permits five removals, while boundary fourteen permits all twelve. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum FROM pg_stat_user_tables;
VACUUM (ANALYZE) stock;
```

## Try it

1. Press play at the defaults. With Oldest snapshot retention boundary = 6, Committed dead-version records = 12, Run vacuum cleanup = On, the Reclaimed versions reading is 5.
2. Release old snapshots up to boundary fourteen. With Oldest snapshot retention boundary = 14, Committed dead-version records = 12, Run vacuum cleanup = On, the Reclaimed versions reading is 12.
3. Leave cleanup disabled. With Oldest snapshot retention boundary = 14, Committed dead-version records = 12, Run vacuum cleanup = Off, the Reclaimed versions reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Boundary six permits five removals, while boundary fourteen permits all twelve. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 24.1. Routine Vacuuming](https://www.postgresql.org/docs/17/routine-vacuuming.html)
