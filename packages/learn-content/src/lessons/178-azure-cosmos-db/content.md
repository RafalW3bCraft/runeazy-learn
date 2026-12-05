## Overview

Azure Cosmos DB charges every operation in request units (RUs) and serves a container's provisioned RU/s from physical partitions, each holding the logical partitions of some partition key values. Here an order service for many tenants writes 2,000 orders a second into one container, and Contoso, the largest tenant, sends most of them. You choose the partition key, the provisioned throughput and Contoso's share, and watch which writes get 429 (request rate too large).

## How it works

- **Request units price every operation:** every read, write and query costs request units, a currency for the CPU, IOPS and memory it needs. Reading a 1 KB item by its ID and partition key costs 1 RU. This example's writes cost 10 RU each, the figure Microsoft's scaling guide assumes for 1 KB writes, so 2,000 writes a second need 20,000 RU/s.
- **Partition keys make logical partitions:** all items with the same partition key value form one logical partition. Azure Cosmos DB hashes the value and maps each logical partition to exactly one physical partition. With /tenantId every Contoso order lands in one logical partition, on one physical partition.
- **Throughput splits evenly across partitions:** provisioned throughput is divided evenly among physical partitions, and each provides at most 10,000 RU/s. 30,000 RU/s means 3 physical partitions of 10,000 each. The one holding Contoso takes 14,667 RU/s and rate limits the excess, while the other two run at 27% normalized RU consumption.
- **A logical partition has hard limits:** because a logical partition lives on one physical partition, it can never get more than 10,000 RU/s, and it can store at most 20 GB. At a 60% share Contoso needs 12,000 RU/s, over the limit whatever the container has.
- **More throughput does not cure a hot key:** raising throughput past 10,000 RU/s per partition splits partitions, to ROUNDUP(RU/s / 10,000) of them, which can take 4 to 6 hours. Each new partition still gets at most 10,000 RU/s, so at 60,000 RU/s Contoso's partition still rate limits 333 writes a second while the container uses 28% of what it pays for.
- **Synthetic keys spread a hot tenant:** a synthetic key such as tenantId and userId joined into one value gives Contoso thousands of logical partitions, which hash across all physical partitions. Each of the 3 partitions then takes 6,667 RU/s and none are rate limited; the price is that a query for all of one tenant's orders now fans out to every partition.

## Try it

1. Press play at the defaults: /tenantId, 30,000 RU/s, Contoso 60% of writes. **Writes rate limited (429)** reads 467/s and **Partition 1 normalized RU** 100%.
2. Set **Provisioned throughput** to 60,000. **Writes rate limited (429)** reads 333/s and **Provisioned RU/s used** 28%.
3. Set **Partition key** to tenantId + userId and **Provisioned throughput** back to 30,000. **Writes rate limited (429)** reads 0/s and **Partition 1 load** 6667 RU/s.
4. Set **Provisioned throughput** to 25,000. **RU/s per partition** reads 8333 RU/s and **Partition 1 normalized RU** 80%, with no writes rate limited.

## Sources

- [Partitioning and horizontal scaling in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/partitioning): logical partitions by partition key value; each maps to one physical partition; up to 10,000 RU/s per physical partition, which implies the same limit per logical partition; 20 GB per logical partition; provisioned throughput divides evenly among physical partitions; hot partitions cause rate limiting
- [Azure Cosmos DB service quotas and default limits (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/concepts-limits): maximum RUs per partition (logical and physical) 10,000; maximum storage per logical partition 20 GB; minimum 400 RU/s for manual throughput
- [Best practices for scaling provisioned throughput (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/scaling-provisioned-throughput-best-practices): scale-ups past physical partitions x 10,000 RU/s split partitions to ROUNDUP(RU/s / 10,000), typically in 4 to 6 hours; below that they are instant
- [Diagnose and troubleshoot "Request rate too large" (429) exceptions (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/troubleshoot-request-rate-too-large): 429 when consumed RUs exceed the provisioned RU/s of a partition; a hot partition key returns many 429s while the overall rate stays low; SDKs retry 429s, typically up to nine times; 1 to 5% of requests rate limited is healthy with even partitions
- [Monitor normalized request units in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/monitor-normalized-request-units): Normalized RU Consumption by PartitionKeyRangeId, one per physical partition, shows a hot partition at 100% while others are at 30% or less
- [Request Units in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/request-units): request units abstract CPU, IOPS and memory; a point read of a 1 KB item costs 1 RU; provisioned throughput is set in steps of 100 RU/s
- [Create a synthetic partition key (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/synthetic-partition-keys): concatenate properties into a synthetic partition key, or add a suffix, to spread writes evenly across partitions
