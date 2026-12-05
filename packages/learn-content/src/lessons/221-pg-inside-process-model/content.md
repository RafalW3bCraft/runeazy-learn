## Overview

PostgreSQL accepts client connections through a supervising server process and normally assigns a separate backend process to each server connection. Those processes share database memory while retaining local execution state. This structure explains why idle connections still have a cost.

## How it works

- **Mechanism:** The listener starts a backend for an accepted connection. Backends attach to shared memory containing buffers and coordination structures, while auxiliary processes perform tasks such as WAL writing and checkpoints. The operating-system process is distinct from an SQL transaction: one backend can execute many transactions over its session lifetime.
- **Worked example:** Each direct client session requires a server backend in this model. A pool can multiplex clients onto four server sessions when its pooling mode and application semantics permit. Shared memory and auxiliary processes are separate from the counted client backends.
- **Operational decisions:** Inspect pg_stat_activity together with operating-system process metrics when diagnosing connection pressure. Bound application connection counts and use pooling where the session semantics fit. The experiment counts only client backends, so it does not claim that the entire server has four processes when a four-session pool is enabled.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Shared memory and auxiliary processes are separate from the counted client backends. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT pid, backend_type, state, application_name FROM pg_stat_activity ORDER BY backend_type, pid;
```

## Try it

1. Press play at the defaults. With Client connections = 12, Use a bounded server pool = Off, Pool backend limit = 4, the Client backends reading is 12.
2. Use a four-backend pool. With Client connections = 12, Use a bounded server pool = On, Pool backend limit = 4, the Client backends reading is 4.
3. Connect twenty clients directly. With Client connections = 20, Use a bounded server pool = Off, Pool backend limit = 4, the Client backends reading is 20.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Shared memory and auxiliary processes are separate from the counted client backends. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 1.2. Architectural Fundamentals](https://www.postgresql.org/docs/17/tutorial-arch.html)
