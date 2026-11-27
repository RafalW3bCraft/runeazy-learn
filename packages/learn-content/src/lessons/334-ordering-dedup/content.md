## Overview

Ordering and deduplication are two promises that retries break unless something keeps them. A producer that does not hear back sends again, so a record can land twice; with several requests in flight, a retried one can land after records sent later; and a consumer that crashes before committing its offset reads records again. Apache Kafka keeps order per partition, and its idempotent producer stops retries from writing duplicates or reordering within a partition. What happens after the log, in the consumer, is still the application's job. Here a payments API produces ledger events for account-42, and a ledger consumer applies them to PostgreSQL.

## How it works

- **One key, one partition, one order:** Kafka orders records only within a partition. The default partitioner hashes a record's key with murmur2 and takes it modulo the partition count, so every event for account-42 goes to ledger-2 of 6 and is read back in the order it was written. Events for different accounts in different partitions have no order between them. Changing the partition count changes the mapping: with 12 partitions account-42 would go to partition 8, so only add partitions to a keyed topic when a reshuffle is acceptable.
- **A lost ack becomes a duplicate:** If the broker appends a batch but its response is lost, the producer retries and, without protection, the batch is appended twice. With enable.idempotence=true, the default since Kafka 3.0, the broker gives each producer an id and every batch carries a sequence number per partition. The broker remembers the last 5 batches from each producer for each partition; a retried batch whose sequence it already has is answered with success and not appended again. 2 lost acks produce 0 duplicates with it and 2 without.
- **Retries could reorder:** With idempotence off and more than one request in flight, a batch that fails can be retried after a later batch has already succeeded, and the partition ends up 1, 3, 2. Idempotence needs acks=all, retries above 0 and max.in.flight.requests.per.connection of at most 5; within those limits the broker refuses a batch that skips a sequence number, so the producer resends in order and order is kept.
- **Consumers still see repeats:** The idempotent producer keeps the log free of duplicates, but a consumer that processes records and crashes before committing its offset reads them again. Make the effect idempotent: here each event has an event_id and the consumer writes INSERT ... ON CONFLICT (event_id) DO NOTHING in the same transaction as the balance change. For Kafka-to-Kafka pipelines, transactions with read_committed consumers give exactly-once processing; for an external database, a unique key or a stored offset is the usual answer.

## Try it

1. Press play at the defaults: 2 lost acks, idempotence on. The payments API retries 2 batches whose acks were lost; the broker answers each as a duplicate without appending. **Retries** reads 2 and **Duplicates** reads 0.
2. Set **Idempotence** to Off and keep **Lost acks** at 2. Each retry is appended again: **Duplicates** reads 2 and the ledger consumer’s **Skipped** reads 2.
3. Set **Lost acks** to 5 with **Idempotence** still Off. **Duplicates** reads 5 and the consumer’s **Delivered** reads 11 for 6 real events.

## Sources

- [Apache Kafka design: message delivery semantics and the idempotent producer](https://kafka.apache.org/41/design/design/)
- [Apache Kafka producer configs (enable.idempotence, max.in.flight.requests.per.connection, acks, retries)](https://kafka.apache.org/41/configuration/producer-configs/)
- [KIP-98: exactly once delivery and transactional messaging](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging)
- [Kafka source: Utils.murmur2 and the default partitioner](https://github.com/apache/kafka/blob/trunk/clients/src/main/java/org/apache/kafka/common/utils/Utils.java)
- [PostgreSQL docs: INSERT ... ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT)
