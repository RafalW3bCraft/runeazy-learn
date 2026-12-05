## Overview

On a shared PostgreSQL server every tenant's connections come from one pool of slots, sized by max_connections. If one tenant's app opens connections and never closes them, it can hold every slot the others need, and their next connections fail. Here three tenants, each with its own login role, share a server with 97 slots open to them. From 08:00 tenant A's app leaks connections; at 09:00 tenants B and C each need 20. You set the leak, a CONNECTION LIMIT for every tenant role and an idle_session_timeout. The server settings are PostgreSQL's defaults; the pool sizes, the leak and the hour are this example's.

## How it works

- **Tenants share one slot pool:** max_connections is typically 100, and superuser_reserved_connections keeps the last 3 for superusers. So 97 slots are open to tenants, first come, first served. Nothing in PostgreSQL splits them between roles unless you set a limit.
- **Leaked connections keep their slots:** a leaked connection was checked out by the app and never closed: it sits idle and keeps its slot. A leak of 1 a minute from 08:00, plus A's pool of 10, holds 70 slots by 09:00. B and C need 40 and only 27 are left: B opens 13 and its other 7 attempts fail with `remaining connection slots are reserved for roles with the SUPERUSER attribute`.
- **A role connection limit:** `ALTER ROLE tenant_a CONNECTION LIMIT 20` caps the role's concurrent connections. A's 21st fails with `too many connections for role "tenant_a"`, so the errors stay with the tenant that caused them, and B and C get their 20. The limit is enforced only approximately, and never for superusers.
- **Too tight a limit hurts everyone:** the same limit applies to every tenant role. At 10, B and C each get only 10 of the 20 they need while 67 slots stand empty. And limits can add up to more than the server has: three roles at 40 is 120 against 97 slots.
- **Reserved slots for the operator:** once tenants hold 97, only a superuser can connect, using the 3 reserved slots. That is how the provider gets in to look at pg_stat_activity and end the leaked sessions with pg_terminate_backend. reserved_connections can keep more slots for roles granted pg_use_reserved_connections.
- **An idle timeout reclaims leaks:** `ALTER ROLE tenant_a SET idle_session_timeout = '60s'` makes the server end any of the role's sessions left idle, outside a transaction, for 60 seconds. Only about a minute of leaks is open at a time: A holds 11. The documentation warns that poolers may not react well to connections being closed under them, which is why it is set per role here. In this example A's pooled connections never sit idle that long.

## Try it

1. Press play at the defaults: a leak of 1 a minute, no connection limit and no idle timeout. **Tenant B refused** reads 7 and **Tenant slots in use** 97 of 97.
2. Set **CONNECTION LIMIT per role** to 20. Tenant A now gets the errors: **Tenant A refused** reads 50, and **Tenant B refused** reads 0.
3. Set **CONNECTION LIMIT per role** to 10. **Tenant B refused** reads 10 while 67 slots stand empty.
4. Set the limit back to -1 and switch on **idle_session_timeout 60s**. **Tenant A connections** reads 11 and **Tenant B refused** 0.

## Sources

- [19.3. Connections and Authentication (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/runtime-config-connection.html): max_connections, typically 100; superuser_reserved_connections, default 3, after which only superusers may connect; reserved_connections, default 0, for roles with pg_use_reserved_connections
- [CREATE ROLE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-createrole.html): CONNECTION LIMIT, -1 by default meaning no limit, counts normal connections only, enforced approximately and never for superusers
- [19.11. Client Connection Defaults (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/runtime-config-client.html): idle_session_timeout and idle_in_transaction_session_timeout, both off by default, and the warning about connection poolers
- [ALTER ROLE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-alterrole.html): a role-specific setting becomes the session default at login
- [src/backend/utils/init/miscinit.c and postinit.c (PostgreSQL)](https://github.com/postgres/postgres/blob/master/src/backend/utils/init/miscinit.c): the messages too many connections for role and remaining connection slots are reserved for roles with the SUPERUSER attribute
- [Choosing the Right Heroku Postgres Plan (Heroku Dev Center)](https://devcenter.heroku.com/articles/heroku-postgres-plans): Essential plans allow 20, 20 and 40 connections
- [Understanding Heroku Postgres Log Statements and Common Errors (Heroku Dev Center)](https://devcenter.heroku.com/articles/postgres-logs-errors): too many connections for role on Essential plans, limited to 20 per user, and what to do about it
