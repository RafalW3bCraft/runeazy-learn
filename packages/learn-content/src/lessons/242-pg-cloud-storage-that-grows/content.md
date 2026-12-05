## Overview

Managed storage growth crosses several layers between a cloud volume and PostgreSQL files. Provisioning more block capacity does not guarantee the file system can use it immediately. Safe automation verifies each layer and retains enough headroom to perform the growth.

## How it works

- **Mechanism:** The backing volume, partition or logical-volume layer, file system and database paths must all expose the intended capacity. The model uses the smaller of volume size and file-system size, then subtracts existing database usage. It intentionally omits provider-specific resize commands and reservations.
- **Worked example:** The database uses eight GiB. Effective capacity is limited by both backing volume and file-system size. Expanding the volume alone leaves two GiB free; making both layers twenty GiB leaves twelve GiB before other reservations.
- **Operational decisions:** Monitor data, WAL, temporary files and archives separately and trigger expansion before a hard limit. Confirm online-growth support for the actual storage stack, validate completion and handle quota or provider failures. Avoid treating disk growth as a repair for unbounded retention from abandoned replication slots.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Expanding the volume alone leaves two GiB free; making both layers twenty GiB leaves twelve GiB before other reservations. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SELECT pg_size_pretty(pg_database_size(current_database()));
-- Also inspect capacity and free space on the data and WAL file systems.
```

## Try it

1. Press play at the defaults. With Provisioned volume GiB = 10, Requested file-system size GiB = 10, the Free database GiB reading is 2.
2. Expand only the backing volume to twenty GiB. With Provisioned volume GiB = 20, Requested file-system size GiB = 10, the Free database GiB reading is 2.
3. Grow the file system to twenty GiB as well. With Provisioned volume GiB = 20, Requested file-system size GiB = 20, the Free database GiB reading is 12.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Expanding the volume alone leaves two GiB free; making both layers twenty GiB leaves twelve GiB before other reservations. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 27.6. Monitoring Disk Usage (27.6.2 Disk Full Failure)](https://www.postgresql.org/docs/17/diskusage.html)
