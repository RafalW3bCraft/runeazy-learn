## Overview

Cloud SQL is Google Cloud's managed service for MySQL, PostgreSQL and SQL Server. It runs the database on a virtual machine with a persistent disk and takes care of backups, replication, maintenance and, in the high availability configuration, failover to a standby in another zone. How the application connects stays your job. A Cloud SQL for PostgreSQL instance accepts a limited number of connections, and each one is a process on the instance. Here an API on Cloud Run scales out during a spike, and every Cloud Run instance keeps a pool of 10 connections to one Cloud SQL Enterprise Plus edition instance. You choose the machine type, the number of Cloud Run instances, and whether Managed Connection Pooling is on.

## How it works

- **The limit follows memory:** the max_connections flag limits concurrent connections, and its default depends on the instance's memory: 100 from 3.75 GB, 400 from 7.5 GB, 500 from 15 GB, 600 from 30 GB, 800 from 60 GB and 1,000 from 120 GB. The db-perf-optimized-N-2 machine type has 16 GB, so its limit is 500.
- **Every connection is a process:** PostgreSQL creates a new process for each connection, which costs memory and setup time. A connection that sits idle in a pool still holds its process and still counts against the limit.
- **Each Cloud Run instance brings its own pool:** each instance of a Cloud Run service opens its own connections, so the total grows as the service scales. 70 instances with a pool of 10 want 700 connections. The database opens 500; the other 200 fail with the error "remaining connection slots are reserved".
- **A bigger machine raises the limit:** db-perf-optimized-N-8 has 64 GB and a default of 800, so the 700 connections fit, 630 of them idle in this example. At 100 Cloud Run instances the service wants 1,000 and 200 are refused again.
- **A pooler shares server connections:** with Managed Connection Pooling, clients connect to a connection pooler on port 6432 and not to PostgreSQL on port 5432. In the default transaction mode a server connection returns to the pool after each transaction, so 700 clients share at most 50 server connections per pooler, the default max_pool_size.
- **A full pool makes clients wait:** when every server connection in the pool is in use, the next client waits, up to query_wait_timeout, 120 seconds by default. Here 70 transactions meet a pool of 50 and 20 wait. Cloud SQL runs 1 pooler for every 4 vCPUs, so the 8 vCPU machine has 2 poolers and 100 server connections.

## Try it

1. Press play at the defaults: the 16 GB machine and 70 Cloud Run instances. **Refused connections** reads 200 and **Connection limit** 500.
2. Set **Machine type** to N-8. **Connection limit** reads 800, **Refused connections** 0 and **Idle server connections** 630.
3. Set **Machine type** back to N-2 and switch on **Managed Connection Pooling**. **PostgreSQL connections** reads 50 and **Waiting for a connection** 20.
4. Set **Machine type** to N-8 again. **Connection poolers** reads 2 and **Waiting for a connection** 0.

## Sources

- [Configure database flags (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/flags): the max_connections flag and its default value for each range of instance memory; changing it needs a restart
- [Quotas and limits (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/quotas): maximum concurrent connections; each Cloud Run instance can have 100 connections with the built-in connection, and the total grows as the service scales
- [Manage database connections (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/manage-connections): connection pools, connection count, exponential backoff, connection timeout and connection duration
- [Managed Connection Pooling overview (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/managed-connection-pooling): a process per connection; connection poolers and pools; 1 pooler per 4 vCPUs; max_pool_size 50, max_client_connections 5,000 and query_wait_timeout 120 seconds by default; transaction and session modes; ports 5432 and 6432; Enterprise Plus edition required
- [Configure Managed Connection Pooling (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/configure-mcp): enabling it with gcloud, which restarts an existing instance; connection pool flags; the client_connections and server_connections metrics
- [Connect from Cloud Run (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/connect-run): connection limits and connection pools for Cloud Run services
- [Cloud SQL for PostgreSQL error messages (Google Cloud docs)](https://docs.cloud.google.com/sql/docs/postgres/error-messages): "Remaining connection slots are reserved" means the maximum allowed connections have been reached
- [Choose a machine series (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/machine-series-overview): the db-perf-optimized-N-2, N-4 and N-8 machine types have 2, 4 and 8 vCPUs and 16, 32 and 64 GB of memory
- [Cloud SQL overview (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/introduction): what Cloud SQL manages; an instance is a virtual machine with a persistent disk
- [About high availability (Cloud SQL for PostgreSQL docs)](https://docs.cloud.google.com/sql/docs/postgres/high-availability): a regional instance has a primary and a standby in two zones, with synchronous replication to both zones' disks
