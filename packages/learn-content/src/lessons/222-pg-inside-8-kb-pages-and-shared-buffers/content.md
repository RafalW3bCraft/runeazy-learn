## Overview

PostgreSQL reads and writes tables and indexes in pages of 8 kB, and keeps the pages it is using in shared buffers, one pool of shared_buffers bytes for every session. When a page is needed and not there, a buffer has to be emptied for it, and the choice decides which other pages the next queries will still find. Here a shop's queries keep 512 MB of hot pages and up to 3584 MB of warm pages in a 4 GB pool, and a nightly job reads the `events` table once. You choose the job, the size of the table and shared_buffers, and watch the shop's hit ratio after the job. The sizes and the shares of reads are this example's.

## How it works

- **Everything moves in 8 kB pages:** every table and index is an array of pages, usually 8 kB: a 24-byte header, 4-byte item identifiers, free space and the rows. PostgreSQL reads and caches whole pages, so 1 GB of table is 131072 pages, and shared_buffers counts buffers of one page each: 4 GB is 524288 buffers.
- **The buffer pool is shared:** shared_buffers is set at server start, 128MB by default. The docs suggest 25% of RAM on a dedicated server with at least 1 GB, and say more than 40% is unlikely to help, because PostgreSQL also relies on the operating system's page cache. A read missing shared buffers goes to the kernel and may still be served from that cache; this example counts only shared buffers.
- **The clock sweep picks a victim:** each buffer has a usage_count. A normal pin raises it by one, up to 5; a page just read in starts at 1. To find a victim, a clock hand moves round the pool: a buffer that is pinned or above 0 is skipped and lowered by one, the first one at 0 is reused. The shop's hot pages are read so often that they never reach 0; warm pages, read now and then, do. The real sweep may lower counts for a few laps before it takes a warm page; this example takes them in order.
- **Big scans read through a ring:** a sequential scan of a table with more than NBuffers / 4 pages gets a BAS_BULKREAD strategy: a ring of 256 kB plus room for its read-ahead, 2304 kB with the default io_combine_limit and effective_io_concurrency, and never more than an eighth of the pool. It reads the whole table through those 288 buffers and leaves the rest alone. A table of exactly a quarter, or less, is read the normal way.
- **Dirty pages break the read ring:** a buffer in the read ring that was dirtied and needs a WAL flush before it can be written is dropped from the ring and replaced through the clock sweep. An UPDATE of every row dirties every page, so the ring degrades to the normal strategy and the table's pages take over the pool. This example's UPDATE fits each new row version on the same page (fillfactor 50, no index on the column), so it reads and writes the table's own pages only.
- **VACUUM keeps its own ring:** VACUUM and ANALYZE use a ring of vacuum_buffer_usage_limit, 2MB by default, also capped at an eighth of shared_buffers. Dirty pages stay in it: VACUUM flushes WAL and writes them itself. Raising the limit, or setting BUFFER_USAGE_LIMIT 0, lets VACUUM run faster but evict useful pages. This example's VACUUM reads every page of the table and leaves the indexes out.

## Try it

1. Press play at the defaults: SELECT count(*) of the 2 GB events table, shared_buffers 4 GB. **Hit ratio after job** reads 99.0% and **Buffer strategy** bulkread ring, 2304 kB.
2. Set **Table size** to 1 GB. 131072 pages is not more than a quarter of the pool. **Hit ratio after job** reads 96.4% and **Warm pages evicted** 1024 MB.
3. Set **Table size** to 2 GB and **Nightly job** to UPDATE every row. The ring degrades. **Warm pages evicted** reads 2048 MB and **Hit ratio after job** 93.9%.
4. Set **Nightly job** to VACUUM. It dirties pages too, but keeps them in its own ring. **Buffers the job fills** reads 2 MB and **Hit ratio after job** 99.0%.

## Sources

- [66.6. Database Page Layout (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/storage-page-layout.html): tables and indexes are arrays of fixed-size pages, usually 8 kB; a 24-byte page header; 4-byte item identifiers
- [19.4. Resource Consumption (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/runtime-config-resource.html): shared_buffers, typically 128MB by default, 25% of RAM as a starting point and rarely more than 40%; vacuum_buffer_usage_limit 2MB, capped at 1/8 of shared_buffers; effective_io_concurrency 16; io_combine_limit 128kB
- [VACUUM (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/sql-vacuum.html): BUFFER_USAGE_LIMIT sets the ring size, 0 disables the strategy, and too large a setting may evict too many other useful pages
- [27.2. The Cumulative Statistics System (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/monitoring-stats.html): pg_stat_io contexts normal, bulkread, bulkwrite and vacuum; evictions and reuses
- [F.25. pg_buffercache (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/pgbuffercache.html): one row per buffer with its relation, block, isdirty and usagecount, the clock-sweep access count; pg_buffercache_usage_counts()
- [src/backend/storage/buffer/README (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/storage/buffer/README): the clock sweep, the buffer ring for large scans and VACUUM, and why a scan that dirties every page degrades to the normal strategy
- [freelist.c, bufmgr.c, buf_internals.h and heapam.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/storage/buffer/freelist.c): StrategyGetBuffer, GetAccessStrategy, GetBufferFromRing, StrategyRejectBuffer, PinBuffer, BM_MAX_USAGE_COUNT 5 and the NBuffers / 4 test in initscan
