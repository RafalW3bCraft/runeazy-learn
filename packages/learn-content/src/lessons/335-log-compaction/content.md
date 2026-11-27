## Overview

Most Kafka topics forget old records after a time limit. A compacted topic forgets differently: it keeps the latest record for every key for as long as the topic exists, and removes only records that a newer one with the same key has replaced. That turns a topic into a table you can rebuild from: read it from the start and you get every key's current value. Here the profile service writes customer addresses to customer-addresses, a Kafka Streams application keeps them in a RocksDB state store, and the log cleaner keeps the topic from growing with every change of address.

## How it works

- **Keep the latest record per key:** With cleanup.policy=compact, the log cleaner builds a map from each key to its latest offset, then recopies the partition's segments keeping only those records. Offsets never change, so the cleaned log has gaps, and the records that remain stay in their original order. 5 customers each updated 4 times is 20 records; after cleaning 5 remain and 15 are removed.
- **Only closed segments, when dirty enough:** A partition is a series of segment files, and the active segment, the one being written, is never cleaned. A segment closes at segment.bytes (1 GiB) or segment.ms (7 days), so on a quiet topic old values can sit in the active segment for a week. The cleaner works on a partition only once its dirty ratio, the share of the log not yet cleaned, reaches min.cleanable.dirty.ratio (0.5 by default); min.compaction.lag.ms and max.compaction.lag.ms set how soon a record may, or must, become eligible.
- **Tombstones delete a key:** A record with a key and a null value is a tombstone. Cleaning removes every older record for that key but keeps the tombstone, so consumers that are behind still see the delete. The tombstone itself is removed once delete.retention.ms (24 hours by default) has passed since the cleaning that reached it. A consumer that falls further behind than that can miss deletes.
- **Compaction keeps state, not history:** Compaction is for topics whose latest value per key is what matters: Kafka's own __consumer_offsets, Kafka Streams changelog topics, Kafka Connect configs. A Streams application that loses its RocksDB store restores it by replaying the compacted changelog, reading one record per key instead of every change. If you need the history as well, use cleanup.policy=compact,delete with a retention limit, or keep the history in a separate topic.

## Try it

1. Press play at the defaults: 5 distinct keys, 4 updates per key. The profile service writes 20 records, the cleaner recopies the closed segments and the state store restores from offset 0. **Removed** reads 15 and **Restore reads** reads 5.
2. Set **Updates per key** to 1 and keep **Distinct keys** at 5. **Records** falls to 5 and **Removed** to 0.
3. Set **Distinct keys** to 10 and **Updates per key** to 8. **Removed** climbs to 70 and **Restore reads** to 10.

## Sources

- [Apache Kafka design: log compaction](https://kafka.apache.org/41/design/design/)
- [Apache Kafka topic configs (cleanup.policy, min.cleanable.dirty.ratio, delete.retention.ms, segment.ms)](https://kafka.apache.org/41/configuration/topic-configs/)
- [Apache Kafka broker configs (log.cleaner.threads, log.cleaner.backoff.ms)](https://kafka.apache.org/41/configuration/broker-configs/)
- [Kafka Streams: fault-tolerant state stores and changelog topics](https://kafka.apache.org/41/streams/architecture/)
