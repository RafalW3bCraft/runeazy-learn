## Overview

Firestore is a document database that needs no capacity planning: it partitions data into key ranges called splits and adds splits as load grows. That takes minutes, so a workload that arrives all at once outruns it. Here an order service starts writing to a new orders collection. You choose how the traffic is ramped, the pattern of document IDs and indexed fields, and the target rate, and you compare what the same writes would need in Bigtable, Google Cloud's store for large amounts of single-keyed data.

## How it works

- **Splits follow the load:** Firestore stores documents in key order and partitions them into splits served by different storage servers. Splitting is not instantaneous: Firestore introduces new split boundaries after a few minutes of sustained load.
- **Throughput doubles every few minutes:** when writes are spread evenly over the key range, write throughput can double every few minutes. This example starts a new collection at 500 writes a second and doubles every 5 minutes, so 4,000 a second takes 3 doublings: 15 minutes. Both figures are this example's; Google publishes neither.
- **Ramp up gradually:** traffic that outpaces splitting meets high latency and errors such as ABORTED and RESOURCE_EXHAUSTED. Sent all at once, 3,500 of the 4,000 writes a second fail at the start here. Doubling the sent rate every 5 minutes reaches the target in the same 15 minutes with none failing.
- **Sequential values make a hot spot:** document IDs that count up put every new write at the end of the key range, and a new split only moves the hot spot. An indexed field that always increases, such as a timestamp, does the same inside the index: Firestore limits such a collection to 500 writes a second.
- **Every write updates its indexes:** a write changes the document and its index entries together. By default each field that is not an array or a map gets an ascending and a descending index, so an order with 6 such fields writes 12 index entries. Exempting a field you never query removes its entries and, for a timestamp, the 500 limit.
- **Bigtable has one index:** a Bigtable table is sorted by a single row key, its only index. Capacity comes from nodes: an SSD node writes up to 14,000 rows a second, an estimate for 1 KB rows. Row keys that count up or start with a timestamp push writes onto a single node there too.

## Try it

1. Press play at the defaults: all at once, automatic IDs, 4,000 writes a second. **Failing at the start** reads 3500/s and **Minutes to target** 15.
2. Set **Ramp** to Double every 5 min. **Failing at the start** reads 0/s and **Minutes to target** still 15.
3. Set **Key pattern** to Indexed timestamp. **Failing after an hour** reads 3500/s and **Minutes to target** never.
4. Set **Key pattern** back to Automatic IDs and **Target rate** to 16,000. **Minutes to target** reads 25 and **Bigtable nodes needed** 2.

## Sources

- [Best practices (Firestore docs)](https://docs.cloud.google.com/firestore/native/docs/best-practices): load-based splitting is not instantaneous; after a few minutes of sustained load Firestore adds split boundaries; spread-out write throughput can double every few minutes; ramp up traffic gradually; do not use monotonically increasing document IDs; a sequential indexed field limits a collection to 500 writes per second; index fanout is the main contributor to write latency
- [Understand reads and writes at scale (Firestore docs)](https://docs.cloud.google.com/firestore/native/docs/understand-reads-writes-scale): key ranges and splits; the Documents and Indexes tables; a write updates the document and its index entries atomically; with sequential IDs the traffic moves to the newly created split; splits are kept for around 24 hours
- [Sharded timestamps (Firestore docs)](https://docs.cloud.google.com/firestore/native/docs/solutions/shard-timestamp): the 500 writes per second limit for sequential indexed fields, and a shard field that raises it to 500 x n
- [Standard edition index overview (Firestore docs)](https://docs.cloud.google.com/firestore/native/docs/standard-index-overview): an ascending and a descending index for each non-array, non-map field; index exemptions; at most 40,000 index entries per document
- [Understand error codes (Firestore docs)](https://docs.cloud.google.com/firestore/native/docs/understand-error-codes): ABORTED, RESOURCE_EXHAUSTED and DEADLINE_EXCEEDED when traffic increases outpace load-based splitting; retry with exponential backoff
- [Understand performance (Bigtable docs)](https://docs.cloud.google.com/bigtable/docs/performance): an SSD node provides up to 14,000 rows per second for writes or 17,000 for reads, estimates for 1 KB rows
- [Schema design best practices (Bigtable docs)](https://docs.cloud.google.com/bigtable/docs/schema-design): each table has one index, the row key; rows are sorted by row key; avoid row keys that start with a timestamp and sequential numeric IDs
