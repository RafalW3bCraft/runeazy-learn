## Overview

Opening a database connection is slow: a TCP handshake, often TLS, authentication, and in PostgreSQL a new backend process for every connection. A connection pool opens a fixed set once and lends them to requests, so each request pays microseconds instead of milliseconds. The pool also sets how many queries run at once, which is why its size matters in both directions. Here a Spring Boot orders API uses HikariCP against PostgreSQL, where the orders role may open at most 10 connections, and 20 requests arrive at once.

## How it works

- **Reuse instead of reconnect:** HikariCP opens its connections ahead of time and keeps them open. `getConnection()` borrows one and `close()` returns it to the pool rather than closing the socket. `maxLifetime` (30 minutes by default) retires connections in turn so they never go stale.
- **Waiting for a connection:** a pool of 5 lets 5 requests query at once. The other 15 threads wait in Hikari’s queue and take connections as they come back, so 20 requests of 20 ms each are served in 4 rounds and the slowest takes 80 ms. A thread waits up to `connectionTimeout` (30 s by default) before failing with “Connection is not available, request timed out”. With a pool of 10 the slowest request takes 40 ms.
- **The database sets the ceiling:** PostgreSQL limits connections server-wide with `max_connections` (100 by default, with 3 reserved for superusers) and per role with `CONNECTION LIMIT`. Raising `maximumPoolSize` to 20 against a role limit of 10 opens only 10; the other 10 attempts fail with FATAL 53300, too many connections for role, and requests are no faster than with 10.
- **Size the fleet, not the pool:** every replica brings its own pool, so 10 replicas with the default of 10 can hold 100 connections before migrations, cron jobs and consoles. A database runs only about as many queries at once as it has cores, so more connections add contention rather than throughput. HikariCP’s pool-sizing guide suggests cores x 2 plus effective spindles as a starting point; with many clients, a server-side pooler such as PgBouncer multiplexes them onto a few server connections.

## Try it

1. Press play at the defaults: 20 concurrent requests, maximumPoolSize 5, role connection limit 10. Five requests query at once and the rest wait at the pool, then reuse the same five connections in rounds. **Queued clients** reads 15 and **Slowest request** 80 ms.
2. Set **maximumPoolSize** to 10. Ten requests run in the first round and ten in the second. **Queued clients** reads 10 and **Slowest request** 40 ms.
3. Set **maximumPoolSize** to 20 and keep the role connection limit at 10. Hikari tries to open 20 connections and PostgreSQL refuses 10 with FATAL 53300. **Queued clients** still reads 10 and **Refused** 10.

## Sources

- [HikariCP: About Pool Sizing](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing)
- [HikariCP: configuration](https://github.com/brettwooldridge/HikariCP#gear-configuration-knobs-baby)
- [PostgreSQL: Connections and authentication, max_connections](https://www.postgresql.org/docs/current/runtime-config-connection.html)
- [PostgreSQL: ALTER ROLE, CONNECTION LIMIT](https://www.postgresql.org/docs/current/sql-alterrole.html)
- [PostgreSQL: error codes, 53300 too_many_connections](https://www.postgresql.org/docs/current/errcodes-appendix.html)
