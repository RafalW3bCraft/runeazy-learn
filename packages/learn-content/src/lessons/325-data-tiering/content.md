## Overview

Most data is read hardest when it is new and rarely once it is old, yet it often has to be kept for weeks or years. Tiering keeps the newest data on fast, expensive storage and moves older data to cheap storage; retention decides when it is deleted altogether. ClickHouse does both with a table TTL and a storage policy of two volumes: local NVMe for hot data and an S3-compatible object store for cold.

## How it works

- **Partition by time:** The logs table is `PARTITION BY toDate(ts)`, so each day's rows live in their own parts. Moving a day to another disk or deleting it is then a whole-part operation, with no row-by-row rewrite. Log shippers insert about 10 GiB a day, and new parts always land on the hot volume.
- **Move by age:** `TTL ts + INTERVAL 7 DAY TO VOLUME 'cold'` moves a day's parts to the cold volume once they are 7 days old. A background move copies each part to the object store, then removes it from local disk. With 14 days kept, the hot volume holds 7 days, 70 GiB, and the cold volume the rest.
- **Delete by retention:** `ts + INTERVAL 14 DAY DELETE` removes rows at 14 days. Expiry happens when ClickHouse merges parts, and merge_with_ttl_timeout, 4 hours by default, sets how often it reruns a TTL merge. With ttl_only_drop_parts set, a part whose rows have all expired is dropped whole. The archive is 14 - 7 = 7 days of 10 GiB: 70 GiB on the object store.
- **Reading cold data costs more:** Queries do not change: the same SQL reads parts from whichever disk holds them. A dashboard over the last day reads only the hot volume; one over the last 10 days also reads 3 days from the object store, over the network and with S3 requests. A query for a day older than the retention finds nothing, because it is gone.

## Try it

1. Press play at the defaults: retention 14 days, hot window 7 days. Logs land on the hot disk, a day at a time moves to the object store and the oldest is dropped; the 30-day-old query finds nothing. **Archived GiB** reads 70 and **Hot GiB** reads 70.
2. Set **Retention days** to 28 and keep **Hot window days** at 7. **Archived GiB** rises to 210, while **Hot GiB** stays at 70.
3. Set **Hot window days** to 3 and **Retention days** to 14. **Archived GiB** reads 110 and **Hot GiB** drops to 30.

## Sources

- [ClickHouse docs: MergeTree (TTL, storage policies, disk types)](https://clickhouse.com/docs/engines/table-engines/mergetree-family/mergetree)
- [ClickHouse docs: manage data with TTL (hot, warm, cold)](https://clickhouse.com/docs/en/guides/developer/ttl)
- [Ceph documentation: Object Gateway S3 API](https://docs.ceph.com/en/latest/radosgw/s3/)
