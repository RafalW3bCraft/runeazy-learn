## Overview

Most data is read hardest when it is new and rarely once it is old, yet it often has to be kept for weeks or years. Tiering keeps the newest data on fast, expensive storage and moves older data to cheap storage; retention decides when it is deleted altogether. ClickHouse does both with a table TTL and a storage policy of two volumes: local NVMe for hot data and an S3-compatible object store for cold.

## How it works

- **Partition by time:** The logs table is `PARTITION BY toDate(ts)`, so each day's rows live in their own parts. Moving a day to another disk or deleting it is then a whole-part operation, with no row-by-row rewrite. Log shippers insert about 10 GiB a day, and new parts land on the hot volume, the first in the policy, while it has room.
- **Move by age:** `TTL ts + INTERVAL 7 DAY TO VOLUME 'cold'` moves a day's parts to the cold volume once they are 7 days old. A background move copies each part to the object store, then removes it from local disk. With 14 days kept, the hot volume holds 7 days, 70 GiB, and the cold volume the rest.
- **Delete by retention:** `ts + INTERVAL 14 DAY DELETE` removes rows at 14 days. Expiry happens when ClickHouse merges parts, and merge_with_ttl_timeout, 4 hours by default, sets how often it reruns a TTL merge. With ttl_only_drop_parts set, a part whose rows have all expired is dropped whole. The archive is 14 - 7 = 7 days of 10 GiB: 70 GiB on the object store.
- **Reading cold data costs more:** Queries do not change: the same SQL reads parts from whichever disk holds them. A dashboard over the last day reads only the hot volume; one over the last 10 days also reads 3 days from the object store, over the network and with S3 requests. A query for a day older than the retention finds nothing, because it is gone.

## Try it

1. Press play at the defaults: retention 14 days, hot window 7 days. Logs land on the hot disk, a day at a time moves to the object store and the oldest is dropped; the 30-day-old query finds nothing. **Archived GiB** reads 70 and **Hot GiB** reads 70.
2. Set **Retention days** to 28 and keep **Hot window days** at 7. **Archived GiB** rises to 210, while **Hot GiB** stays at 70.
3. Set **Hot window days** to 3 and **Retention days** to 14. **Archived GiB** reads 110 and **Hot GiB** drops to 30.

## Sources

- [MergeTree table engine (ClickHouse docs, no date shown)](https://clickhouse.com/docs/engines/table-engines/mergetree-family/mergetree): TTL actions TO DISK, TO VOLUME and DELETE; expired data removed at merges, so a SELECT between merges may see it; storage policies as ordered volumes, new parts on the first volume with enough space; background moves and background_move_pool_size; system.storage_policies and system.disks
- [Manage data with TTL (time-to-live) (ClickHouse docs, no date shown)](https://clickhouse.com/docs/en/guides/developer/ttl): merge_with_ttl_timeout default 14400 seconds (4 hours); hot/warm/cold with TO DISK and TO VOLUME; system.parts disk_name; ALTER TABLE ... MATERIALIZE TTL
- [External disks for storing data (ClickHouse docs, no date shown)](https://clickhouse.com/docs/operations/storing-data): disk types s3, azure_blob_storage, hdfs, gcs; the s3 type works with S3-compatible object stores
- [ClickHouse source: MergeTreeSettings.cpp (master, read 2026-12-04)](https://raw.githubusercontent.com/ClickHouse/ClickHouse/master/src/Storages/MergeTree/MergeTreeSettings.cpp): merge_with_ttl_timeout = 3600 * 4, the minimum delay before repeating a delete-TTL merge; ttl_only_drop_parts drops a part whole when all its rows have expired
- [ClickHouse source: ServerSettings.cpp and ErrorCodes.cpp (master, read 2026-12-04)](https://raw.githubusercontent.com/ClickHouse/ClickHouse/master/src/Core/ServerSettings.cpp): background_move_pool_size default 8 threads; ErrorCodes.cpp lists code 499 as S3_ERROR
- [ClickHouse source: MergeTreePartsMover.cpp (master, read 2026-12-04)](https://raw.githubusercontent.com/ClickHouse/ClickHouse/master/src/Storages/MergeTree/MergeTreePartsMover.cpp): a move clones the part onto the target disk, then swaps it for the active part
- [Ceph Object Gateway S3 API (Ceph docs, latest)](https://docs.ceph.com/en/latest/radosgw/s3/): Ceph's RESTful API is compatible with the basic data access model of the Amazon S3 API
