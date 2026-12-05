## Overview

BigQuery is Google Cloud's serverless data warehouse: you send SQL and it allocates the compute. With on-demand pricing, the default, a query is charged for the bytes it processes, so what a query scans is what it costs. Here an analyst queries shop.events, this example's table of 8 columns and 90 daily partitions that holds 2,880 GiB. You choose the columns the query selects, its filter on the partitioning column, and whether it ends with LIMIT 100.

## How it works

- **You pay for bytes processed:** an on-demand query is charged per TiB of data processed, counted in logical (uncompressed) bytes. On 5 December 2026 the pricing page shows $6.25 per TiB for Iowa (us-central1), with the first 1 TiB a month free. Prices differ by region.
- **Columns are stored separately:** BigQuery stores each column on its own, and a query is charged for the total data in the columns it uses. SELECT * reads all 8 columns, 32 GiB for each day here. Three narrow columns read 4 GiB.
- **LIMIT does not shrink the scan:** on a table that is not clustered, LIMIT changes the rows returned, not the data read. SELECT * with LIMIT 100 still processes 2,880 GiB, which is $17.58 at that price.
- **A partition filter prunes days:** the table is partitioned by day on event_ts. A filter on that column lets BigQuery skip the partitions outside it, and pruned partitions are not counted. 7 days of 3 columns is 28 GiB.
- **Isolate the partitioning column:** BigQuery must be able to choose the partitions without reading table data. Arithmetic on the column, such as event_ts + INTERVAL 7 DAY > CURRENT_TIMESTAMP(), or an unsupported function, scans every partition.
- **A dry run shows the bytes first:** a dry run validates the query and reports the bytes it will process. It uses no slots and is not charged. The maximum bytes billed setting then fails a query whose estimate is over your limit, without a charge.

## Try it

1. Press play at the defaults: SELECT * with LIMIT 100 and no date filter. **Bytes processed** reads 2880 GiB and **Cost per run** $17.58.
2. Set **Columns** to 3 columns. **Bytes processed** reads 360 GiB.
3. Set **Date filter** to 7 days, arithmetic. **Bytes processed** stays at 360 GiB and **Partitions scanned** at 90 of 90.
4. Set **Date filter** to 7 days, constant range. **Bytes processed** reads 28 GiB and **Cost per run** $0.17.

## Sources

- [Estimate and control costs (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/best-practices-costs): on-demand queries are billed by bytes read, in logical bytes; a dry run estimates them; LIMIT does not reduce the data read on a table that is not clustered; maximum bytes billed fails a query over the limit without a charge; table preview is free
- [BigQuery pricing (Google Cloud)](https://cloud.google.com/bigquery/pricing): on-demand price per TiB by region ($6.25 for Iowa on 5 December 2026), first 1 TiB a month free, charged for the columns you select even with LIMIT, 10 MB minimum, capacity pricing in slots
- [Overview of BigQuery storage (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/storage_overview): table data is stored in columnar format, each column separately
- [Query partitioned tables (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/querying-partitioned-tables): partition pruning, pruned partitions are not counted, which filters prune and which scan the whole table, the require partition filter option
- [Introduction to partitioned tables (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/partitioned-tables): daily partitions on a TIMESTAMP column, when to partition or cluster, 10,000 partitions per table
- [Introduction to clustered tables (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/clustered-tables): block pruning, up to four clustering columns, cost known only after the query runs
- [Run a query (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/running-queries): a dry run uses no slots and is not charged
- [Data types (GoogleSQL reference)](https://docs.cloud.google.com/bigquery/docs/reference/standard-sql/data-types): logical size of each data type, such as 8 bytes for INT64 and TIMESTAMP
- [Optimize query computation (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/best-practices-performance-compute): avoid SELECT *, use SELECT * EXCEPT, query only the columns you need
- [Create custom query quotas (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/custom-quotas): custom daily quotas on data processed, 200 TiB a day per project by default
- [Understand slots (BigQuery docs)](https://docs.cloud.google.com/bigquery/docs/slots): slots, and the on-demand and capacity-based pricing models
