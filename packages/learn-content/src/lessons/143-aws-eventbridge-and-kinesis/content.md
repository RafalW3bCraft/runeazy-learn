## Overview

Amazon Kinesis Data Streams stores records in shards, and each shard is a fixed unit of capacity: it accepts up to 1,000 records or 1 MB a second and serves reads at up to 2 MB a second. The partition key of a record decides its shard, so capacity only helps where the keys send the records. Amazon EventBridge works differently: an event bus matches each event against rules and delivers it to targets, with no shards to size. Here producers write 2,400 clickstream records a second, 1 KB each (this example's workload), to a stream that four consumer applications read; one of them publishes an order event to an EventBridge bus for each checkout. You choose the number of shards, the partition key and whether the consumers use enhanced fan-out.

## How it works

- **A shard is a fixed unit of capacity:** each shard accepts up to 1,000 records or 1 MB a second and serves reads at up to 2 MB a second. A provisioned stream's capacity is the sum of its shards: 4 shards take up to 4,000 records a second, on paper.
- **The partition key picks the shard:** Kinesis hashes each record's partition key with MD5 to a 128-bit number and stores the record in the shard whose hash key range contains it. Every record with the same key lands on the same shard, in the order written.
- **A hot key throttles one shard:** with shop ID as the key, one big shop sends 1,200 records a second to a single shard, more than its 1,000. With 4 shards that shard is offered 1,500 a second and 500 fail with ProvisionedThroughputExceededException while the other shards carry 300 each. Adding shards cannot split one key.
- **Consumers share the read rate:** consumers that poll with GetRecords share each shard's 2 MB a second. In this model 4 consumers get 500 records a second each, so a shard written at 600 a second leaves every consumer 100 a second further behind, until records pass the retention period, 24 hours by default, unread.
- **Enhanced fan-out is dedicated:** a consumer registered for enhanced fan-out gets its own 2 MB a second per shard, pushed over HTTP/2 with SubscribeToShard. It adds a data retrieval cost and a consumer-shard hour cost, and a stream allows 20 registered consumers, or 50 in On-demand Advantage mode.
- **EventBridge routes and Kinesis retains:** an EventBridge rule matches each event against an event pattern and sends it to up to five targets, retrying a failed delivery for 24 hours and up to 185 times by default. There is no partition key or shard to plan. A Kinesis stream keeps every record for its retention period so that several consumers can each read all of it, in shard order, and read it again.

## Try it

1. Press play at the defaults: 4 shards, shop ID as the partition key. **Throttled writes** reads 500/s: **Shard 1 incoming** is 1500/s while **Other shards, each** is 300/s.
2. Set **Shards** to 8. **Throttled writes** still reads 350/s: the big shop's 1,200 a second cannot be split.
3. Set **Shards** back to 4 and **Partition key** to Session ID. **Throttled writes** reads 0/s, but **Behind per consumer** reads 400/s.
4. Turn on **Enhanced fan-out**. **Read share per shard** reads 2000/s and **Behind per consumer** 0/s.

## Sources

- [Amazon Kinesis Data Streams terminology and concepts (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/key-concepts.html): a stream is a set of shards; a shard supports up to 1,000 records or 1 MB a second for writes and 2 MB a second with 5 transactions a second for reads; MD5 maps a partition key of up to 256 characters to a shard's hash key range
- [Quotas and limits (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/service-sizes-and-limits.html): per-shard write and read limits; GetRecords at 5 calls a second per shard; 20 registered consumers per stream, 50 in On-demand Advantage mode
- [PutRecords (Kinesis Data Streams API reference)](https://docs.aws.amazon.com/kinesis/latest/APIReference/API_PutRecords.html): all records with the same partition key map to the same shard; up to 500 records a request; failed entries carry ProvisionedThroughputExceededException
- [Choose the right mode to stream in (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/how-do-i-size-a-stream.html): the provisioned sizing formula; On-demand mode splits shards evenly and does not isolate a single hot key
- [Develop enhanced fan-out consumers with dedicated throughput (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/enhanced-consumers.html): shared consumers split 2 MB a second per shard; enhanced fan-out gives each consumer its own, pushed over HTTP/2; propagation delay and cost
- [Troubleshoot Kinesis Data Streams consumers (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/troubleshooting-consumers.html): consumers whose total reads exceed the per-shard limits; GetRecords.IteratorAgeMilliseconds and the retention period
- [Change the data retention period (Kinesis Data Streams docs)](https://docs.aws.amazon.com/streams/latest/dev/kinesis-extended-retention.html): records are kept 24 hours by default and up to 8,760 hours (365 days)
- [Amazon EventBridge event bus (default and Classic) (Amazon EventBridge docs)](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-event-bus.html): a bus evaluates each event against its rules; each rule can have up to five targets
- [How EventBridge retries delivering events (Amazon EventBridge docs)](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-rule-retry-policy.html): retries for 24 hours and up to 185 times by default, then the event is dropped unless a dead-letter queue is configured
- [Amazon EventBridge event patterns (Amazon EventBridge docs)](https://docs.aws.amazon.com/eventbridge/latest/userguide/eb-event-patterns.html): an event pattern has the same structure as the events it matches
