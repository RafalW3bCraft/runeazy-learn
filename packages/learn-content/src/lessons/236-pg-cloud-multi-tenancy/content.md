## Overview

A managed PostgreSQL platform must decide which resources tenants share and which boundaries isolate them. Separate servers, separate databases and shared tables have different cost and containment properties. A tenant identifier in an HTTP request alone is not a trusted isolation mechanism.

## How it works

- **Mechanism:** Authentication must establish trusted tenant context before access is authorized. Roles, privileges and possibly row-security policies restrict operations at the database boundary. The owner-check experiment makes one rule visible, but privileged roles, table ownership and trusted context handling require separate consideration.
- **Worked example:** One allowed read and two cross-tenant read attempts use explicit owner labels. Enforcing the illustrated tenant check returns no other tenant data. Authentication, database roles and trusted context construction are prerequisites beyond this simple owner comparison.
- **Operational decisions:** Choose isolation according to blast radius, operational cost and customer requirements. Test cross-tenant reads and writes using the actual application role, including reuse of pooled connections. Audit backup access, restore destinations, logs and support tooling; data isolation must survive operations as well as ordinary SELECT statements.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Authentication, database roles and trusted context construction are prerequisites beyond this simple owner comparison. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
ALTER TABLE tenant_items ENABLE ROW LEVEL SECURITY;
-- Define USING and WITH CHECK policies against authenticated, trusted tenant context.
-- Test with the application role, not a superuser.
```

## Try it

1. Press play at the defaults. With Enforce tenant scope on access = On, the Cross-tenant reads reading is 0.
2. Bypass tenant filtering. With Enforce tenant scope on access = Off, the Cross-tenant reads reading is 2.
3. Restore the tenant boundary. With Enforce tenant scope on access = On, the Cross-tenant reads reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Authentication, database roles and trusted context construction are prerequisites beyond this simple owner comparison. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 5.9. Row Security Policies](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)
