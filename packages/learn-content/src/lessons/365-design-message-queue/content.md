## Overview

A message queue lets services hand work to each other without both being up at once, and its first promise is that an acknowledged message is not lost. Apache Kafka keeps each topic partition as an append-only log copied to several brokers; one is the leader, the rest follow. The producer's acks setting and the topic's min.insync.replicas decide when a write counts as safe and when Kafka would rather refuse it.

## How it works

- **A partition is a replicated log:** Each partition has a leader and followers; with replication.factor 3 there are 3 copies. Producers write to the leader, which appends records at the next offset. Followers fetch from the leader and append the same records in the same order. The KRaft controller records each partition's leader and its in-sync replica set (ISR): the replicas that are keeping up.
- **Acknowledge only what the ISR holds:** With `acks=all`, the default since Kafka 3.0, the leader acknowledges a record only when every replica currently in the ISR has it. A follower that stops fetching for longer than `replica.lag.time.max.ms` (30 seconds by default) is dropped from the ISR so it cannot stall writes.
- **A floor on durability:** Dropping slow replicas could shrink the ISR to the leader alone. `min.insync.replicas` sets the smallest ISR that may accept an acks=all write; below it the leader refuses with NOT_ENOUGH_REPLICAS. With 3 replicas and min.insync.replicas 2, losing one broker is tolerated (5 of 5 writes acknowledged) and losing two stops writes (0 of 5) rather than keeping a single copy.
- **Consumers read to the high watermark:** The high watermark is the highest offset every in-sync replica has. Consumers only see records below it, so they never act on a record that a leader failover could take away. Each consumer group commits its own offset in the log and resumes from there.

## Try it

1. Press play at the defaults: 3 in-sync replicas, min in-sync replicas 2. Both followers fetch every record, the leader acknowledges all 5 and the consumers read them. **Writes acked** reads 5 and **Copies per write** reads 3.
2. Set **In-sync replicas** to 1 and keep **Min in-sync replicas** at 2. Every produce request is refused with NOT_ENOUGH_REPLICAS. **Writes acked** reads 0 and **Copies per write** reads 0.
3. Set **Min in-sync replicas** to 1 and keep **In-sync replicas** at 1. Writes flow again. **Writes acked** reads 5, but **Copies per write** reads 1.

## Sources

- [Apache Kafka documentation: replication and the ISR](https://kafka.apache.org/documentation/#replication)
- [Apache Kafka: producer configs (acks, enable.idempotence)](https://kafka.apache.org/documentation/#producerconfigs)
- [Apache Kafka: topic configs (min.insync.replicas)](https://kafka.apache.org/documentation/#topicconfigs)
- [KIP-679: producer enables the strongest delivery guarantee by default (Kafka 3.0)](https://cwiki.apache.org/confluence/display/KAFKA/KIP-679%3A+Producer+will+enable+the+strongest+delivery+guarantee+by+default)
