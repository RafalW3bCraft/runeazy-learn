## Overview

A stream join pairs records from two unbounded inputs that share a key and are close enough in time. Unlike a database join, neither side is ever complete, so the processor has to keep records waiting for a partner and decide when a partner can no longer come. Here an ad server writes impressions and a click tracker writes clicks to Kafka, keyed by ad id, and a Kafka Streams application joins each click to its impression so billing only charges for clicks on ads that were really shown.

## How it works

- **Join on a key inside a time window:** A KStream-KStream join is always windowed. With JoinWindows.ofTimeDifferenceAndGrace(4 s, 2 s) a click joins an impression with the same ad id when their timestamps are at most 4 seconds apart, in either direction. Both topics must be co-partitioned, with the same number of partitions and the same key, so matching records reach the same task. Of six ads whose clicks came 1 to 6 seconds after the impression, 3 join at these settings.
- **Stream time and grace decide what is late:** Kafka Streams orders by event time, and a task's stream time is the largest timestamp it has seen. A record's delay is stream time minus its own timestamp. In this model, once the delay is more than the window plus the grace period, the record is dropped; Kafka itself enforces this through window store retention. A click stamped at second 5 that arrives when stream time is 12 has a delay of 7, more than 4 + 2, so it never joins; a grace of 3 seconds would have admitted it.
- **Window stores hold both sides:** Every record from both sides is written to a RocksDB window store and kept for the window's full size, twice the time difference, plus grace: 10 seconds here. Each store is backed by a changelog topic, so a task that moves to another instance restores its state before it joins again. A wider window or longer grace finds more matches and holds more state, for every key, all the time.
- **A table join looks up the latest value:** A KStream-KTable join has no window. Each click looks up the current row for its key in a table built from a compacted topic, such as campaigns, and only stream records produce output; a table update on its own emits nothing. With a versioned store (Kafka 3.5 and later) the lookup uses the table's value as of the click's timestamp, with its own grace period for late table updates.

## Try it

1. Press play at the defaults: 4 window seconds, 2 grace seconds. Impressions and clicks flow into Kafka, the attribution app writes and fetches its window stores, and joined clicks go on to billing. **Joined** reads 3 and **Late drops** reads 1.
2. Set **Grace seconds** to 3 and keep **Window seconds** at 4. **Late drops** falls to 0 and **Joined** rises to 4.
3. Set **Window seconds** to 6 and **Grace seconds** to 2. **Joined** climbs to 6 and **Retain s** to 14.

## Sources

- [Kafka Streams DSL: joining (KStream-KStream, KStream-KTable, co-partitioning)](https://kafka.apache.org/documentation/streams/developer-guide/dsl-api.html#joining)
- [Kafka Streams core concepts: stream time and out-of-order handling](https://kafka.apache.org/documentation/streams/core-concepts)
- [JoinWindows (ofTimeDifferenceAndGrace) Javadoc](https://kafka.apache.org/41/javadoc/org/apache/kafka/streams/kstream/JoinWindows.html)
- [KIP-914: Join processor semantics for versioned stores](https://cwiki.apache.org/confluence/display/KAFKA/KIP-914%3A+DSL+Processor+Semantics+for+Versioned+Stores)
