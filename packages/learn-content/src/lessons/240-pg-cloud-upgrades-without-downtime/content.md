## Overview

Database upgrades combine engine compatibility, extensions, data transfer and endpoint switching. Minor updates and major-version migrations follow different procedures. A claim of zero downtime requires a tested application-level definition, including connection interruption and write cutover.

## How it works

- **Mechanism:** Prepare and validate a replacement before retiring the old writer, then use a controlled cutover with one writing authority. Depending on the strategy, pg_upgrade or logical replication may move data, each with prerequisites and limitations. The model enforces a fenced-old-writer and ready-replacement promotion guard rather than promising instantaneous migration.
- **Worked example:** The old writer starts available. Stopping it before a candidate is ready creates an interruption. The guarded replacement promotes only when the candidate is ready and the old writer is fenced, restoring one writable endpoint.
- **Operational decisions:** Inventory extensions, collations, client compatibility and replication restrictions before scheduling a major upgrade. Rehearse validation and rollback, and define the point after which reverse data movement would be required. Drain client sessions and test endpoint retries. A brief guarded interruption may remain even when the data copy happens online.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The guarded replacement promotes only when the candidate is ready and the old writer is fenced, restoring one writable endpoint. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
-- Run against a prepared test environment with matching prerequisites:
-- pg_upgrade --check [old/new binary and data-directory options]
-- Validate extensions and application behavior before cutover.
```

## Try it

1. Press play at the defaults. With Old writer is stopped or fenced = Off, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 1.
2. Stop the old writer before preparing a replacement. With Old writer is stopped or fenced = On, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 0.
3. Prepare and promote a replacement with the old writer fenced. With Old writer is stopped or fenced = On, Replacement is ready = On, Request replacement promotion = On, the Writable endpoints reading is 1.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. The guarded replacement promotes only when the candidate is ready and the old writer is fenced, restoring one writable endpoint. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 18.6. Upgrading a PostgreSQL Cluster](https://www.postgresql.org/docs/17/upgrading.html)
