## Overview

A service that keeps many customers in one PostgreSQL database usually puts them in the same tables, with a tenant_id column on every row. Row-level security makes PostgreSQL itself add the tenant filter to every query, but not for every role: the table owner skips it unless the table is forced, and superusers and roles with BYPASSRLS always skip it. Here an invoicing API serves 50 tenants with 200 invoices each, 10,000 rows in one invoices table. You choose the isolation, the role the API's queries run as, and FORCE ROW LEVEL SECURITY. The tenant count, row counts and pool sizes are this example's; the bypass rules and connection defaults are PostgreSQL's.

## How it works

- **A policy filters every query:** after `ALTER TABLE invoices ENABLE ROW LEVEL SECURITY` and `CREATE POLICY tenant_isolation ON invoices USING (tenant_id = current_setting('app.tenant_id', true))`, PostgreSQL adds the expression to every query on the table, before the query's own conditions. Each request first runs `set_config('app.tenant_id', 'alder', true)`, which lasts only for its transaction. Alder's `SELECT * FROM invoices` returns its own 200 rows; the other 9,800 are silently left out.
- **New rows are checked too:** a policy for all commands with no WITH CHECK uses its USING expression for new rows as well. An INSERT that stamps Alder's row with tenant_id 'birch' fails with `new row violates row-level security policy for table "invoices"`. Rows a SELECT cannot see are skipped without an error; rows an INSERT may not add raise one.
- **The table owner skips policies:** the table owner normally bypasses row security. If the API connects as the role that ran the migrations and owns the table, the policy is never applied: Alder gets all 10,000 rows, 9,800 of them other tenants', and the forged INSERT succeeds.
- **FORCE applies them to the owner:** `ALTER TABLE invoices FORCE ROW LEVEL SECURITY` makes the owner subject to the policies too. Only the owner can enable row security or add policies, so the safer shape is still an API role that owns nothing; FORCE covers the day someone connects as the owner anyway.
- **BYPASSRLS always skips them:** superusers and roles with the BYPASSRLS attribute bypass row security on every table, FORCE or not. Supabase's secret key works through such a role, service_role. It belongs in server-side jobs that do their own checks, never in a client.
- **A database per tenant costs connections:** a separate database per tenant needs no policy, but a connection reaches exactly one database, so the API needs a pool per tenant. 50 pools of 5 want 250 connections; with max_connections at its default 100 and 3 slots reserved for superusers, 153 are refused. This model holds every pool open at once and leaves out a pooler in front.

## Try it

1. Press play at the defaults: a shared table with RLS on, queries as app_user and FORCE off. Alder gets only its own invoices, and the forged INSERT is rejected. **Rows from other tenants** reads 0 and **Rows Alder sees** 200.
2. Set **Query runs as** to app_owner (table owner). The policy is skipped and every response is red. **Rows from other tenants** reads 9800 and **Forged rows for Birch** 1.
3. Switch on **FORCE ROW LEVEL SECURITY**. The owner is filtered like everyone else. **Rows from other tenants** reads 0 and **Row policy** Applied (FORCE).
4. Set **Query runs as** to service_role (BYPASSRLS), leaving FORCE on. The policy is skipped again. **Rows from other tenants** reads 9800.

## Sources

- [5.10. Row Security Policies (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/ddl-rowsecurity.html): all normal access must be allowed by a policy once row security is enabled; default-deny when no policy exists; the expression runs before the query's conditions; superusers and BYPASSRLS roles always bypass; table owners normally bypass unless FORCE ROW LEVEL SECURITY; only the owner can enable row security or add policies; row_security = off raises an error instead of filtering
- [CREATE POLICY (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-createpolicy.html): USING filters existing rows silently; WITH CHECK raises an error for new rows; an ALL policy without WITH CHECK uses its USING expression for both
- [ALTER TABLE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-altertable.html): ENABLE, DISABLE, FORCE and NO FORCE ROW LEVEL SECURITY; NO FORCE is the default
- [CREATE ROLE (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/sql-createrole.html): BYPASSRLS and NOBYPASSRLS, NOBYPASSRLS the default; pg_dump sets row_security off
- [9.28. System Administration Functions (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/functions-admin.html): set_config with is_local true lasts for the current transaction; current_setting with missing_ok returns NULL
- [19.3. Connections and Authentication (PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/runtime-config-connection.html): max_connections typically 100; superuser_reserved_connections 3; reserved_connections 0
- [22.1. Overview (Managing Databases, PostgreSQL 19 docs)](https://www.postgresql.org/docs/current/manage-ag-overview.html): a connection can access only one database; by default all users can connect to all databases
- [src/backend/utils/misc/rls.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/utils/misc/rls.c): check_enable_rls, the order of the checks: RLS enabled, BYPASSRLS, owner without FORCE
- [Supabase: Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security): policies for anon and authenticated, auth.uid(), views bypass RLS by default, secret keys and service_role bypass RLS
- [Supabase: Understanding API keys](https://supabase.com/docs/guides/api/api-keys): publishable and secret keys, the Postgres role each maps to, service_role has BYPASSRLS
