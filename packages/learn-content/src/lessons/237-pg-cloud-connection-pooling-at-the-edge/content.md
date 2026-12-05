## Overview

A managed PostgreSQL provider puts a connection pooler at the edge of each database, so that thousands of short-lived clients do not each need a PostgreSQL backend. Neon, for example, gives every compute two hostnames: the direct one, and the same name with `-pooler` added, which reaches PgBouncer running in transaction mode. Here a SaaS API runs as serverless function instances against a 1 CU compute, and keeps each tenant's rows apart with row-level security policies that read `current_setting('app.tenant_id')`. You choose how many instances run, which hostname the app uses, and how it sets the tenant. The workload is this example's: each instance holds one connection and serves one request a second, 100 ms of it inside a transaction.

## How it works

- **Two hostnames for one compute:** the pooled hostname is the direct one with `-pooler` added to the endpoint ID. Both reach the same compute and the same data. Neon recommends the pooled one for web and serverless apps and the direct one for work that needs one continuous session.
- **Direct connections share a hard limit:** each PostgreSQL connection is its own operating-system process, so the compute caps them with `max_connections`. On Neon that is floor(compute size x 450.61), between 100 and 4,000: 450 at 1 CU, with 7 reserved for the Neon superuser. 600 direct clients get 443 connections, and the other 157 fail with `FATAL: remaining connection slots are reserved`.
- **Transaction mode multiplexes:** in `pool_mode=transaction` PgBouncer lends a server connection only for one transaction and takes it back at COMMIT. 600 clients that each spend 100 ms of every second in a transaction need about 60 server connections, and the pooler accepts up to 10,000 clients.
- **One pool per user and database:** PgBouncer keeps a separate pool for each user and database pair, capped by `default_pool_size`, which Neon sets to 90% of `max_connections`: 405 at 1 CU. A client that finds its pool full waits, and is disconnected after `query_wait_timeout`, 120 seconds. Every pool draws on the same `max_connections`.
- **Session state stays on the server connection:** in transaction mode PgBouncer does not reset a server connection when it goes back to the pool, so a plain `SET app.tenant_id` stays on that server connection, and the next client to get it inherits the value. PgBouncer restores only parameters PostgreSQL reports to the client, and a custom setting is never one of them. `SET LOCAL`, or `set_config(..., true)`, ends with the transaction and is safe.
- **Keep a direct path for session work:** migrations, pg_dump, LISTEN, session-level advisory locks and anything else that needs one session belong on the direct hostname. That only works if the app leaves direct slots free: pooled at 600 instances it holds 60 server connections and leaves 383; direct it holds all 443 and the migration job is refused too. The model leaves out Neon's own sessions and which server connection PgBouncer hands out next.

## Try it

1. Press play at the defaults: 600 instances on the pooled host, each setting its tenant with SET LOCAL. **Postgres connections** reads 60, **Pooler client connections** 600 and **Direct slots left** 383.
2. Set **App connects via** to Direct host. Each instance now needs its own backend. **Refused connections** reads 157, **Postgres connections** 443 and **Direct slots left** 0.
3. Set **App connects via** back to Pooled and **Tenant context** to SET once, then queries. **Cross-tenant read risk** reads 600/s.
4. Keep the plain SET, set **App connects via** to Direct host and **Function instances** to 400. **Cross-tenant read risk** reads 0/s, **Refused connections** 0 and **Direct slots left** 43.

## Sources

- [Connection pooling (Neon Docs)](https://neon.com/docs/connect/connection-pooling): the -pooler hostname; PgBouncer with pool_mode=transaction, max_client_conn=10000, default_pool_size of 90% of max_connections, max_prepared_statements=1000 and query_wait_timeout=120; one pool per user and database; max_connections by compute size and 7 connections reserved for the Neon superuser; features not supported on pooled connections; SET carrying over to the next client and the SET LOCAL workaround; use a direct connection for migrations, pg_dump and session state
- [Postgres compatibility (Neon Docs)](https://neon.com/docs/reference/compatibility): max_connections = max(100, min(4000, floor(compute_size x 450.61)))
- [PgBouncer features](https://www.pgbouncer.org/features.html): session, transaction and statement pooling; the SQL feature map for transaction pooling (SET/RESET, LISTEN, WITH HOLD cursors, PREPARE, session-level advisory locks: never)
- [PgBouncer configuration](https://www.pgbouncer.org/config.html): pool_mode, default_pool_size (default 20), query_wait_timeout (default 120), server_reset_query run only in session pooling unless server_reset_query_always, track_extra_parameters and which parameters can be tracked, LIFO reuse of server connections
- [PgBouncer changelog](https://www.pgbouncer.org/changelog.html): 1.26.0 tracks search_path on PostgreSQL 18 and above by default
- [SET (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-set.html): SET SESSION lasts until the end of the session; SET LOCAL only until the end of the current transaction
- [13.3. Explicit Locking: Advisory Locks (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/explicit-locking.html): session-level advisory locks are held until released or the session ends; a session that already holds a lock always gets it again
