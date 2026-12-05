## Overview

A table is an executable data contract. Choose types for values that have a stable meaning, constraints for invariants that every writer must obey, and JSONB for genuinely variable attributes. The database can reject a bad row even when an application forgets a validation check.

## How it works

- **Mechanism:** A primary key identifies a row, a foreign key connects identities, and a CHECK restricts allowed values. A CHECK expression returning NULL does not reject the row, so required values also need NOT NULL. JSONB supports structured documents and indexing, but it does not automatically supply a schema for every nested field.
- **Worked example:** Four candidate rows include a duplicate ID and a negative quantity. With both illustrated constraints enabled, two rows are accepted. Constraints are evaluated before adding each candidate to the accepted set.
- **Operational decisions:** Keep frequently joined or constrained attributes in explicit columns. Validate JSON shape where it matters, choose indexes for observed predicates, and test duplicate, missing and malformed values. The experiment inserts four independent candidates so one rejected insert does not abort the other three; a real SQL transaction needs deliberate error handling.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Constraints are evaluated before adding each candidate to the accepted set. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
CREATE TABLE stock (id bigint PRIMARY KEY, qty integer NOT NULL CHECK (qty > 0), attrs jsonb NOT NULL DEFAULT '{}');
INSERT INTO stock VALUES (1, 5, '{"colour":"blue"}');
```

## Try it

1. Press play at the defaults. With Enforce unique IDs = On, Enforce positive quantities = On, the Accepted inserts reading is 2.
2. Disable the positive-quantity check. With Enforce unique IDs = On, Enforce positive quantities = Off, the Accepted inserts reading is 3.
3. Disable both illustrated constraints. With Enforce unique IDs = Off, Enforce positive quantities = Off, the Accepted inserts reading is 4.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Constraints are evaluated before adding each candidate to the accepted set. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 5.5. Constraints](https://www.postgresql.org/docs/17/ddl-constraints.html)
