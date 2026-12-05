## Overview

PgBouncer sits between application clients and PostgreSQL server sessions. It reduces the number of database backends needed for a large client population, while introducing a lease queue and a pooling mode that the application must understand.

## How it works

- **Mechanism:** Session pooling assigns a server session for the client connection lifetime. Transaction pooling returns it after a transaction ends. Features that depend on persistent session state need special care in transaction mode; support also depends on PgBouncer configuration and version. A client socket is not a permanently reserved PostgreSQL backend in that mode.
- **Worked example:** Twenty clients request a lease from five open server connections, leaving fifteen waiting. Growing the pool to ten reduces the queue to ten. Requesting twenty cannot exceed the ten available server sessions in this snapshot.
- **Operational decisions:** Budget pools across every application process and every database-user pair. Keep headroom for administration, replication and maintenance. Monitor waiting clients, active servers and transaction duration; growing a pool can merely move the queue into PostgreSQL. Test prepared statements, temporary state and session settings against the selected pooling mode.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Requesting twenty cannot exceed the ten available server sessions in this snapshot. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
; illustrative pgbouncer.ini
[pgbouncer]
pool_mode = transaction
default_pool_size = 5
max_client_conn = 200
```

## Try it

1. Press play at the defaults. With Simultaneous clients = 20, Pool server connections = 5, Available server slots = 10, the Queued clients reading is 15.
2. Open ten server connections. With Simultaneous clients = 20, Pool server connections = 10, Available server slots = 10, the Queued clients reading is 10.
3. Request twenty with ten server slots. With Simultaneous clients = 20, Pool server connections = 20, Available server slots = 10, the Queued clients reading is 10.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Requesting twenty cannot exceed the ten available server sessions in this snapshot. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PgBouncer docs: features](https://www.pgbouncer.org/features.html)
