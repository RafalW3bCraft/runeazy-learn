## Overview

Opening a database connection is slow: a TCP handshake, often TLS, authentication, and in PostgreSQL a new backend process for every connection. A connection pool opens a fixed set once and lends them to requests, so each request pays microseconds instead of milliseconds. The pool also sets how many queries run at once, which is why its size matters in both directions. Here a Spring Boot orders API uses HikariCP against PostgreSQL, where the orders role may open at most 10 connections, and 20 requests arrive at once.

## How it works

- **Reuse instead of reconnect:** HikariCP opens its connections ahead of time and keeps them open. `getConnection()` borrows one and `close()` returns it to the pool rather than closing the socket. `maxLifetime` (30 minutes by default) retires connections in turn, never while in use, so they are replaced before database or network time limits close them.
- **Waiting for a connection:** a pool of 5 lets 5 requests query at once. The other 15 threads wait in Hikari’s queue and take connections as they come back, so 20 requests of 20 ms each are served in 4 rounds and the slowest takes 80 ms. A thread waits up to `connectionTimeout` (30 s by default) before failing with “Connection is not available, request timed out”. With a pool of 10 the slowest request takes 40 ms.
- **The database sets the ceiling:** PostgreSQL limits connections server-wide with `max_connections` (typically 100 by default, with 3 reserved for superusers) and per role with `CONNECTION LIMIT`. Raising `maximumPoolSize` to 20 against a role limit of 10 opens only 10; the other 10 attempts fail with FATAL 53300, too many connections for role, and requests are no faster than with 10.
- **Size the fleet, not the pool:** every replica brings its own pool, so 10 replicas with the default of 10 can hold 100 connections before migrations, cron jobs and consoles. A database runs only about as many queries at once as it has cores, so more connections add contention rather than throughput. HikariCP’s pool-sizing guide suggests cores x 2 plus effective spindles as a starting point; with many clients, a server-side pooler such as PgBouncer multiplexes them onto a few server connections.

## Try it

1. Press play at the defaults: 20 concurrent requests, maximumPoolSize 5, role connection limit 10. Five requests query at once and the rest wait at the pool, then reuse the same five connections in rounds. **Queued clients** reads 15 and **Slowest request** 80 ms.
2. Set **maximumPoolSize** to 10. Ten requests run in the first round and ten in the second. **Queued clients** reads 10 and **Slowest request** 40 ms.
3. Set **maximumPoolSize** to 20 and keep the role connection limit at 10. Hikari tries to open 20 connections and PostgreSQL refuses 10 with FATAL 53300. **Queued clients** still reads 10 and **Refused** 10.

## Sources

- [About Pool Sizing (HikariCP wiki)](https://github.com/brettwooldridge/HikariCP/wiki/About-Pool-Sizing): connections = (core_count x 2) + effective_spindle_count as a starting point, 9 for a 4-core server with one disk; a core runs one thread at a time; a small pool of a few dozen connections at most; test under load
- [HikariCP README, configuration](https://github.com/brettwooldridge/HikariCP#gear-configuration-knobs-baby): `maximumPoolSize` default 10; `connectionTimeout` default 30000 ms, then an SQLException; `maxLifetime` default 30 minutes, never retiring an in-use connection, with small per-connection attenuation; leave `minimumIdle` unset for a fixed-size pool
- [HikariPool.java (HikariCP source)](https://github.com/brettwooldridge/HikariCP/blob/dev/src/main/java/com/zaxxer/hikari/pool/HikariPool.java) and [MicrometerMetricsTracker.java](https://github.com/brettwooldridge/HikariCP/blob/dev/src/main/java/com/zaxxer/hikari/metrics/micrometer/MicrometerMetricsTracker.java): SQLTransientConnectionException "Connection is not available, request timed out"; `hikaricp.connections.pending` and `.active` gauges
- [SQL Databases (Spring Boot 4.2 reference)](https://docs.spring.io/spring-boot/reference/data/sql.html): HikariCP is preferred whenever it is available and comes with the JDBC and Data JPA starters
- [19.3. Connections and Authentication (PostgreSQL documentation)](https://www.postgresql.org/docs/current/runtime-config-connection.html): `max_connections` typically 100, `superuser_reserved_connections` 3
- [CREATE ROLE (PostgreSQL documentation)](https://www.postgresql.org/docs/current/sql-createrole.html): CONNECTION LIMIT caps a role's concurrent connections, -1 means no limit, enforced approximately and never for superusers
- [miscinit.c (PostgreSQL source)](https://github.com/postgres/postgres/blob/master/src/backend/utils/init/miscinit.c) and [Appendix A. PostgreSQL Error Codes](https://www.postgresql.org/docs/current/errcodes-appendix.html): FATAL "too many connections for role", SQLSTATE 53300 too_many_connections
- [1.2. Architectural Fundamentals (PostgreSQL documentation)](https://www.postgresql.org/docs/current/tutorial-arch.html): the server forks a new process for each connection
- [PgBouncer features](https://www.pgbouncer.org/features.html): in transaction pooling a server connection is assigned to a client only during a transaction
