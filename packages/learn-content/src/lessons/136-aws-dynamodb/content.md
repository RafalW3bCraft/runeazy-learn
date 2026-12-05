## Overview

Amazon DynamoDB is a serverless key-value and document database. It stores a table's items in partitions and picks the partition from a hash of each item's partition key. Every read and write costs capacity units that depend on the item's size, and each partition can deliver only so many units a second. Here a shop's Orders table, provisioned with 6,000 read and 4,000 write capacity units on 4 partitions, takes 1,200 reads and 300 writes a second for today's orders. You choose the partition key, the item size and whether reads are strongly consistent. The table's capacity, its 4 partitions and the request rates are this example's numbers. The model keeps one key value on one partition, treats adaptive capacity as instant, and leaves out burst capacity and retries.

## How it works

- **Reads cost units per 4 KB:** a strongly consistent read of an item up to 4 KB takes 1 read unit, an eventually consistent read (the default) half a unit, and a transactional read 2. Sizes round up to the next 4 KB, so a 10 KB item counts as 12 KB: 3 units strongly consistent, 1.5 eventually consistent.
- **Writes cost units per 1 KB:** a write of an item up to 1 KB takes 1 write unit, and a transactional write 2. Sizes round up to the next 1 KB, so writing a 10 KB item takes 10 units, and an update of one attribute still pays for the whole item.
- **The partition key picks the partition:** DynamoDB hashes the partition key value to choose the partition that stores an item. With the order date as key, every request for today's orders carries the same value, so all of it lands on one partition.
- **A partition has a ceiling:** every partition is designed to deliver at most 3,000 read units and 1,000 write units a second. Past that it throttles reads and writes independently, with the reason KeyRangeThroughputExceeded, even when the table as a whole has capacity to spare.
- **Adaptive capacity has limits:** DynamoDB lets a hot partition take more than its even share of the table's provisioned capacity: 2,400 read units a second are served here against a share of 1,500. It cannot go past the partition maximum or the table's total. DynamoDB can also split one key's items across partitions by sort key, but not when traffic follows an ever increasing sort key, as an order time does.
- **Spread the keys to spread the load:** a key with many values that are used about equally, such as the customer ID, spreads the same requests over all 4 partitions: 900 read and 750 write units a second on each, and nothing is throttled.

## Try it

1. Press play at the defaults: order date as key, 10 KB items, strongly consistent reads. **Writes throttled** reads 200/s and **Reads throttled** 200/s, while **Write capacity used** is 25%.
2. Switch off **Strongly consistent reads**. **Reads throttled** reads 0/s and **Read units per read** 1.5 RCU. **Writes throttled** stays at 200/s.
3. Set **Item size** to 3 KB. **Writes throttled** reads 0/s and **Partition 1 writes** 900 WCU/s.
4. Set **Item size** back to 10 KB, switch **Strongly consistent reads** on and set **Partition key** to Customer ID. **Partition 1 reads** reads 900 RCU/s, **Partition 1 writes** 750 WCU/s, and nothing is throttled.

## Sources

- [DynamoDB read and write operations (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/read-write-operations.html): read units per 4 KB (strongly consistent 1, eventually consistent one-half, transactional 2) and write units per 1 KB (transactional 2); sizes round up; UpdateItem is charged for the larger of the before and after item sizes
- [Best practices for designing and using partition keys effectively in DynamoDB (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html): every partition is designed to deliver a maximum of 3,000 read units and 1,000 write units a second; a 20 KB item allows 600 strongly consistent reads a second on one item
- [Designing partition keys to distribute your workload in DynamoDB (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-uniform-load.html): hot partitions; a creation date rounded to the day is a key with bad uniformity, a user ID with many users a good one
- [DynamoDB burst and adaptive capacity (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/burst-adaptive-capacity.html): adaptive capacity raises a hot partition's capacity while traffic stays within the table's total provisioned capacity and the partition maximum; burst capacity keeps up to 300 seconds of unused capacity
- [Key range throughput exceeded (hot partitions) (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/throttling-key-range-limit-exceeded-mitigation.html): partition-level throttling is independent for reads and writes, occurs regardless of the table's total capacity and in both capacity modes; remedies and CloudWatch metrics
- [Diagnosing throttling (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/throttling-diagnosing-workflow.html): ThrottlingReasons such as TableWriteKeyRangeThroughputExceeded and how they differ from TableWriteProvisionedThroughputExceeded
- [Partitions and data distribution in DynamoDB (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.Partitions.html): partitions on SSDs replicated across Availability Zones; the partition key value is hashed to choose the partition
- [Using write sharding to distribute workloads evenly in your DynamoDB table (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html): date keys with a random or calculated suffix from 1 to 200, and the cost of reading a day back
- [DynamoDB read consistency (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html): eventually consistent reads are the default and may not reflect a recent write; ConsistentRead returns the most up-to-date data
- [What is Amazon DynamoDB? (Amazon DynamoDB docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html): a serverless, fully managed NoSQL database with key-value and document data models
