## Overview

Locks protect data and structures while concurrent operations proceed. A wait is normal when a conflicting holder will finish; a deadlock is a cycle of transactions that cannot all move forward. PostgreSQL detects a deadlock and aborts one transaction so another can proceed.

## How it works

- **Mechanism:** Represent each waiting transaction as an edge toward the transaction blocking it. If A waits for B and B waits for A, the wait-for graph contains a cycle. A common lock acquisition order avoids this particular cycle, while aborting a victim removes its held locks and breaks the illustrated dependency.
- **Worked example:** A holds the first lock and waits for B, while B holds the second and waits for A. The explicit wait-for graph contains one cycle. A consistent acquisition order or removing one victim breaks that cycle.
- **Operational decisions:** Keep transactions short, acquire related resources in a consistent order and retry an aborted transaction as a whole when appropriate. Use pg_blocking_pids to investigate blockers rather than assuming every timeout is a deadlock. Statement cancellation, lock timeouts and deadlock errors have different meanings and recovery implications.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A consistent acquisition order or removing one victim breaks that cycle. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT pid, pg_blocking_pids(pid) AS blockers, wait_event_type, wait_event FROM pg_stat_activity WHERE cardinality(pg_blocking_pids(pid)) > 0;
```

## Try it

1. Press play at the defaults. With Acquire the same pair in opposite order = On, Abort one victim transaction = Off, the Wait cycles reading is 1.
2. Acquire resources in a common order. With Acquire the same pair in opposite order = Off, Abort one victim transaction = Off, the Wait cycles reading is 0.
3. Keep opposite acquisition and abort one victim. With Acquire the same pair in opposite order = On, Abort one victim transaction = On, the Wait cycles reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A consistent acquisition order or removing one victim breaks that cycle. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 13.3. Explicit Locking](https://www.postgresql.org/docs/17/explicit-locking.html)
