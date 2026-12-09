## Overview

A report runs `SELECT ... FROM orders o JOIN customers c ON c.id = o.customer_id ORDER BY o.total`. Its plan is a Sort over a Hash Join: the join reads 500,000 orders and builds a hash table from the customers. The executor runs this tree by asking the top node for rows, and each node asks its children. Two nodes need memory: the Hash, limited to work_mem x hash_mem_multiplier, and the Sort, limited to work_mem. When either needs more, it writes temporary files instead. You choose work_mem, hash_mem_multiplier and how many customers are hashed. The row sizes (128 bytes per customer in the hash table, 128 per row in the sort) and the 500,000 orders are this example's.

## How it works

- **Nodes pull rows on demand:** the executor is a demand-pull pipeline. Each call of a node must deliver one more row or report that it is done. The top Sort calls the Hash Join, which calls its two Seq Scans. A Sort is the exception that proves the rule: it must read its whole input before it can return the first row in order, so the client waits for the join to finish.
- **The hash is built before the probe:** a Hash Join first pulls every row of its inner side (the customers) into a hash table, then reads the outer side (the orders) and probes the table with each row. The table may use work_mem x hash_mem_multiplier: 4MB x 2.0 = 8 MB at the defaults. Each customer takes 128 bytes here: 16 bytes of hash join header, 16 of tuple header and 96 of data, plus an 8-byte bucket pointer.
- **Batches come in powers of two:** if the table will not fit, the planner splits the join into batches by hash value. Batch 0 stays in memory; the rows of the other batches, from both sides, go to temporary files and are joined one batch at a time. The count is always a power of two: 100,000 customers need 13.2 MB against 8 MB, so 2 batches; 300,000 need about 5 batches' worth, so 8. In this model the estimate is exact; in a real run the executor doubles the batches when one outgrows memory.
- **A multiplier lifts only the hash limit:** hash_mem_multiplier only multiplies the limit of hash-based nodes: hash joins, hash aggregation, Memoize. Its default is 2.0 since PostgreSQL 15 (1.0 before). Raising it to 8 cuts 400,000 customers from 8 batches to 2, but the Sort still has only work_mem and still goes to disk.
- **A large sort merges sorted runs:** a sort keeps rows in memory while they fit in work_mem and then uses quicksort. Past that it writes sorted runs to temporary tapes and merges them: EXPLAIN shows `Sort Method: external merge  Disk: ...`. The 500,000 rows need 61 MB here, so only work_mem 64MB sorts them in memory. This model reduces tuplesort's memory accounting and merge passes to "fits or not".
- **Temporary files leave evidence:** EXPLAIN ANALYZE shows `Batches` on the Hash and `Sort Method` on the Sort; with more than one batch the disk space is not shown. log_temp_files (default -1, off) logs each temporary file and its size when it is deleted, and pg_stat_database counts temp_files and temp_bytes. temp_file_limit (default -1, no limit) cancels a transaction whose process goes over it. The cost of no spill is memory: at work_mem 64MB this one query holds 113.9 MB.

## Try it

1. Press play at the defaults: work_mem 4MB, hash_mem_multiplier 2 and 100k customers. **Hash Batches** reads 2 and **Temp written** 70.4 MB.
2. Set **Customers hashed** to 400k rows. **Hash Batches** reads 8 and **Temp files** 15.
3. Set **hash_mem_multiplier** to 8. **Hash Batches** drops to 2, but **Sort Method** still reads external merge.
4. Set **work_mem** to 64MB. **Hash Batches** reads 1, **Sort Method** quicksort and **Temp written** 0 MB, while **Query memory, peak** reads 113.9 MB.

## Sources

- [51.6. Executor (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/executor.html): a demand-pull pipeline; each call of a node delivers one more row or reports that it is done; a Sort reads all of its input before returning its first row
- [19.4. Resource Consumption (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/runtime-config-resource.html): work_mem default 4MB per sort or hash operation before temporary files; hash limit work_mem x hash_mem_multiplier, default 2.0; temp_file_limit default -1
- [14.1. Using EXPLAIN (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/using-explain.html): Sort Method in memory or on disk; Buckets and Batches on the Hash; disk use of extra batches not shown
- [19.8. Error Reporting and Logging (PostgreSQL 19 docs)](https://www.postgresql.org/docs/19/runtime-config-logging.html): log_temp_files default -1; one entry per temporary file, with its size, when it is deleted
- [nodeHash.c and nodeHashjoin.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/executor/nodeHash.c): ExecChooseHashTableSize; get_hash_memory_limit; batches a power of two, doubled at run time when a batch outgrows memory
- [tuplesort.c (PostgreSQL REL_19_STABLE)](https://github.com/postgres/postgres/blob/REL_19_STABLE/src/backend/utils/sort/tuplesort.c): sort in memory while within workMem, else sorted runs on temporary tapes and a merge; quicksort and external merge
- [PostgreSQL 15 release notes](https://www.postgresql.org/docs/release/15.0/): hash_mem_multiplier default raised to 2.0
