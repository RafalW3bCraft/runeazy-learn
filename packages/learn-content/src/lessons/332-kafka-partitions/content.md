## Overview

A Kafka topic is split into partitions, and a consumer group reads it by giving each partition to exactly one of its members. That rule keeps every partition's records in order for the group, and it sets a hard ceiling: a group can never have more busy members than the topic has partitions. Here the orders service writes 1,800 records a second to the orders topic; the fulfilment group's members each process up to 500 a second, write to PostgreSQL and commit their offsets. Whether the group keeps up depends on how many partitions there are and how they are shared out.

## How it works

- **One partition, one member:** Kafka's design guarantees that each partition is consumed by exactly one member of each group at a time, so a member's position in a partition is a single offset. A group with more members than partitions leaves the extra members idle: with 3 partitions, members 4 to 8 heartbeat and wait. To add parallelism you add partitions, and since a record's partition comes from its key, adding partitions to a keyed topic moves where new records for a key go.
- **The range assignor:** The default partition.assignment.strategy is [RangeAssignor, CooperativeStickyAssignor], which assigns with the range assignor. For each topic it sorts the members and gives each a contiguous range of partitions: x // y each, with the first x % y members taking one more. 6 partitions over 4 members is P0-P1, P2-P3, P4 and P5. With 1,800 records a second spread evenly, the first two members get 600 a second against a capacity of 500, so lag grows 200 a second even though the group as a whole could process 2,000.
- **Rebalances move partitions:** When a member joins, leaves, or is presumed dead, the coordinator reassigns partitions. A member is dropped if no heartbeat arrives within session.timeout.ms (45 s by default) or if it does not call poll within max.poll.interval.ms (5 minutes). With the classic eager protocol every member gives up all its partitions during the rebalance; the cooperative sticky assignor revokes only the partitions that move; and the newer consumer group protocol (group.protocol=consumer, KIP-848) has the coordinator compute assignments and hand them out incrementally, without a group-wide barrier.
- **Lag is log end minus committed:** The command kafka-consumer-groups.sh --describe shows, per partition, CURRENT-OFFSET (the group's committed next offset), LOG-END-OFFSET and LAG, the difference. Lag that rises steadily on some partitions but not others points at the assignment or a hot key, not at the group's total capacity. Lag counts records, not time; to know how late you are, divide by the drain rate or measure event age.

## Try it

1. Press play at the defaults: 6 topic partitions, 4 group consumers. Every member fetches and commits, but **Lag per s** reads 200: two members own two partitions each and get 600 records a second against 500. **Active** reads 4.
2. Set **Group consumers** to 6 and keep **Topic partitions** at 6. Each member now owns one partition, 300 records a second. **Rows per s** rises from 1,600 to 1,800 and **Lag per s** falls to 0.
3. Set **Topic partitions** to 3 and **Group consumers** to 8. Only three members fetch; **Idle** reads 5 and **Lag per s** climbs to 300.

## Sources

- [Design | Apache Kafka (4.1)](https://kafka.apache.org/41/design/design/): a topic is a set of totally ordered partitions, each consumed by exactly one consumer in each subscribing group at a time
- [Consumer and Share Consumer Configs | Apache Kafka (4.4)](https://kafka.apache.org/44/configuration/consumer-configs/): partition.assignment.strategy [RangeAssignor, CooperativeStickyAssignor], session.timeout.ms 45 s, heartbeat.interval.ms 3 s, max.poll.interval.ms 5 min, max.poll.records 500, group.protocol classic by default
- [Broker Configs | Apache Kafka (4.4)](https://kafka.apache.org/44/configuration/broker-configs/): group.consumer.assignors uniform,range; offsets.topic.num.partitions 50
- [Basic Kafka Operations | Apache Kafka (4.4)](https://kafka.apache.org/44/operations/basic-kafka-operations/): kafka-consumer-groups.sh --describe columns CURRENT-OFFSET, LOG-END-OFFSET, LAG; adding partitions moves where keys go
- [RangeAssignor.java (Apache Kafka source)](https://raw.githubusercontent.com/apache/kafka/trunk/clients/src/main/java/org/apache/kafka/clients/consumer/RangeAssignor.java): per-topic ranges, consumers in lexicographic order, the first ones take one extra
- [ConsumerCoordinator.java (Apache Kafka source)](https://raw.githubusercontent.com/apache/kafka/trunk/clients/src/main/java/org/apache/kafka/clients/consumer/internals/ConsumerCoordinator.java): the eager protocol revokes all partitions before rejoining
- [GroupCoordinatorService.java (Apache Kafka source)](https://raw.githubusercontent.com/apache/kafka/trunk/group-coordinator/src/main/java/org/apache/kafka/coordinator/group/GroupCoordinatorService.java): the offsets topic is created with cleanup.policy=compact
- [KIP-848: The Next Generation of the Consumer Rebalance Protocol](https://cwiki.apache.org/confluence/display/KAFKA/KIP-848%3A+The+Next+Generation+of+the+Consumer+Rebalance+Protocol): coordinator-computed assignment with uniform and range assignors, no global barrier, GA in Kafka 4.0
