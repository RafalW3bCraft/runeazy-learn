## Overview

Streaming replication carries PostgreSQL WAL from a primary to standbys. A standby receives, persists and replays that history to maintain another physical copy. The stages have separate positions, so connected does not mean fully applied.

## How it works

- **Mechanism:** The primary WAL sender and standby WAL receiver transport changes, while recovery applies them. Sent, written, flushed and replayed positions answer different questions. The record counter measures the whole gap from primary durability to standby replay. Adjacent WAL positions tell you where it accumulated.
- **Worked example:** The primary durable position is twelve and the replica applied position is four. The difference is eight logical records. Sending, receiving, flushing and applying WAL are distinct positions in real monitoring; this example compares only durability and replay.
- **Operational decisions:** Sample the same standby twice. Subtract adjacent positions to locate a growing backlog. If sent, written and flushed move together while replay falls behind, check for paused recovery, conflicts or CPU pressure. A delayed standby status report can distort a single reading.
- **Model boundaries:** The counter uses logical records. The standby diagnosis exercise uses byte positions from two simulated reports. WAL records vary in size. Converting a byte gap into time requires measured generation and replay rates.

## Inspect the operation

On the primary, sample the same directly connected standby twice in separate transactions. The three differences are in bytes. Check reply_time for the age of its most recent report.

```sql
SELECT application_name, pid, reply_time,
       pg_wal_lsn_diff(sent_lsn, write_lsn) AS sent_to_write_bytes,
       pg_wal_lsn_diff(write_lsn, flush_lsn) AS write_to_flush_bytes,
       pg_wal_lsn_diff(flush_lsn, replay_lsn) AS flush_to_replay_bytes
FROM pg_stat_replication;
```

## Try it

1. Press play at the defaults. With Primary durable record = 12, Replica applied record = 4, the Replay lag records reading is 8.
2. Replay through record twelve. Both primary and standby are at record 12. The replay backlog falls to 0 records.
3. Keep replay at four while the primary reaches sixteen. The primary is at record 16 and the standby is at record 4. The replay backlog rises to 12 records.

## Model limits

The exercises use a single primary, one WAL timeline per report pair and synthetic samples. The record counter and the byte-position reports use different units. An 8 MiB gap gives neither a transaction count nor an estimate of the time to catch up.

## Sources

- [PostgreSQL 17 docs: 26.2. Log-Shipping Standby Servers](https://www.postgresql.org/docs/17/warm-standby.html)
- [PostgreSQL 17 · WAL sender statistics](https://www.postgresql.org/docs/17/monitoring-stats.html#MONITORING-PG-STAT-REPLICATION-VIEW)
- [PostgreSQL 17 · WAL position arithmetic](https://www.postgresql.org/docs/17/functions-admin.html#FUNCTIONS-ADMIN-BACKUP)
