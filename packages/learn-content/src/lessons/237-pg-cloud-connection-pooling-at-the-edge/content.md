## Overview

A managed service can offer a pooler endpoint in front of each database or cluster. It absorbs client connection churn while bounding server sessions. The platform must route authenticated clients to the correct tenant pool and preserve the semantics promised by that endpoint.

## How it works

- **Mechanism:** Pool sizing is typically scoped by database and user, so many tenant pools can consume a large shared server-session budget. The endpoint selects the correct destination and grants a lease within that budget. The example shows one pool and one hard backend limit, making overload visible as queued clients.
- **Worked example:** Twenty clients request a lease from five open server connections, leaving fifteen waiting. Growing the pool to ten reduces the queue to ten. Requesting twenty cannot exceed the ten available server sessions in this snapshot.
- **Operational decisions:** Provide clear pooling-mode documentation, tenant authentication, connection limits and timeout behavior. Drain or reroute endpoints during failover and certificate rotation. Observe per-tenant waiting time and pool utilization; moving pooling closer to clients does not remove network latency or make a long transaction release its backend early.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Requesting twenty cannot exceed the ten available server sessions in this snapshot. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
; illustrative tenant route
[databases]
tenant_a = host=tenant-a.internal dbname=app
[pgbouncer]
pool_mode = transaction
default_pool_size = 5
```

## Try it

1. Press play at the defaults. With Simultaneous clients = 20, Pool server connections = 5, Available server slots = 10, the Queued clients reading is 15.
2. Open ten server connections. With Simultaneous clients = 20, Pool server connections = 10, Available server slots = 10, the Queued clients reading is 10.
3. Request twenty with ten server slots. With Simultaneous clients = 20, Pool server connections = 20, Available server slots = 10, the Queued clients reading is 10.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Requesting twenty cannot exceed the ten available server sessions in this snapshot. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PgBouncer docs: configuration](https://www.pgbouncer.org/config.html)
