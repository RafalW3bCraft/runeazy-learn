## Overview

PostgreSQL normally stores table and index data in eight-kibibyte pages. Shared buffers cache these pages so backends can reuse them. Row width and access order determine how many pages a scan touches and whether later accesses can reuse them.

## How it works

- **Mechanism:** A heap page contains a fixed header, item identifiers, free space and tuple bytes. Line pointers let tuples move within a page while item positions remain addressable. The example reserves 24 header bytes and four bytes per item, includes the tuple header in the chosen footprint, and uses a small LRU cache to make reuse visible.
- **Worked example:** An 8192-byte page reserves 24 bytes for its header and four bytes per line pointer. The simplified 128-byte tuple footprint fits 61 tuples per page, so 200 rows span four pages. Two sequential scans thrash a two-page LRU buffer but reuse a four-page buffer.
- **Operational decisions:** Use EXPLAIN with BUFFERS to distinguish shared-buffer hits from reads, then account for the operating-system cache too. PostgreSQL buffer replacement is not the exact LRU policy used here, and a shared read does not prove a physical disk operation. Alignment, TOAST, free space and dead tuples also affect real page occupancy.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Two sequential scans thrash a two-page LRU buffer but reuse a four-page buffer. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```sql
SHOW block_size;
SHOW shared_buffers;
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM stock;
```

## Try it

1. Press play at the defaults. With Rows to scan = 200, Tuple footprint bytes = 128, Buffer page slots = 2, the Example page reads reading is 8.
2. Keep all four example pages in shared buffers. With Rows to scan = 200, Tuple footprint bytes = 128, Buffer page slots = 4, the Example page reads reading is 4.
3. Increase tuple footprint to 512 bytes. With Rows to scan = 200, Tuple footprint bytes = 512, Buffer page slots = 2, the Example page reads reading is 28.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Two sequential scans thrash a two-page LRU buffer but reuse a four-page buffer. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [PostgreSQL 17 docs: 65.6. Database Page Layout](https://www.postgresql.org/docs/17/storage-page-layout.html)
