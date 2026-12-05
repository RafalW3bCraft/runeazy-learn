## Overview

A managed database restore is a customer-visible workflow built on a physical recovery chain. It needs a selected source, recoverable target, isolated destination and a verified endpoint. Backups being present is weaker than a demonstrated ability to restore the requested history.

## How it works

- **Mechanism:** Select a compatible base backup and complete WAL interval on the correct timeline, create a destination, recover to the chosen target, then validate it before publishing access. A missing segment can make later targets unreachable. Recovery metadata must be scoped to the right tenant and source database.
- **Worked example:** The physical base backup represents record four and the requested target is record ten. Recovery needs the complete intervening WAL prefix. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base.
- **Operational decisions:** Offer restore-to-new-instance behavior where appropriate so verification does not overwrite a working database. Display the available recovery interval accurately and test archive gaps. Protect credentials, encryption keys and backup access separately. The experiment shows prefix coverage only; orchestration, timestamps, timelines and validation are explained rather than simulated.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "source": "tenant-a-db", "baseRecord": 4, "targetRecord": 10, "destination": "tenant-a-restore", "publishAfterValidation": true }
```

## Try it

1. Press play at the defaults. With Contiguous WAL through record = 12, Requested recovery record = 10, Use a physical base backup = On, the Recovery target reached reading is 1.
2. Lose the WAL suffix after record eight. With Contiguous WAL through record = 8, Requested recovery record = 10, Use a physical base backup = On, the Recovery target reached reading is 0.
3. Use a logical dump instead of a physical base backup. With Contiguous WAL through record = 12, Requested recovery record = 10, Use a physical base backup = Off, the Recovery target reached reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A logical dump can restore its own contents but cannot be used as this physical WAL-replay base. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 25.3. Continuous Archiving and Point-in-Time Recovery (PITR)](https://www.postgresql.org/docs/17/continuous-archiving.html)
