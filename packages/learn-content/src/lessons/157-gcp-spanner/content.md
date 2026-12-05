## Overview

Spanner is Google Cloud's relational database that spreads one database over many servers and still keeps transactions externally consistent. It scales by cutting each table into splits, ranges of the primary key, and moving them between servers, so the order of your keys decides where writes land. Here an application inserts one row for every user action into a UserAccessLogs table on a regional instance. You choose the primary key design, the write rate and the compute capacity.

## How it works

- **Splits are ranges of the primary key:** Spanner stores rows in order of primary key and divides them into splits, each a range of contiguous rows. It adds and removes split boundaries by size and load and gives servers work in units of splits. Rows of a table interleaved in a parent are stored next to their parent row.
- **A node is 1000 processing units:** compute capacity is set in processing units, and 1000 of them equal 1 node. Each node of a regional instance provides a peak of about 3,500 writes a second at 100% CPU, throughput grows in line with capacity, and Google recommends staying at or under 65% CPU.
- **An increasing key writes to one split:** with PRIMARY KEY (LastAccess, UserId) every new row sorts after the last one, so all inserts go to the last split and the one server that holds it. At 10,000 inserts a second this model serves 3,500 and delays 6,500.
- **More nodes do not cool a hot split:** raising 4000 processing units to 8000 adds four servers that receive no inserts, so 6,500 a second are still delayed while average CPU falls from 25% to 13%. The split statistics name the cause, MOVING_HOT_SPOT: the hotspot moves on before Spanner can split it.
- **Random keys spread the writes:** a UUID version 4, or a bit-reversed sequence, has no order in time, so inserts land all over the key space and every server takes a share: 1,250 a second each on 8 nodes. The cost is that rows written together are no longer stored together.
- **A shard column keeps time order:** a ShardId column, a hash modulo N placed before the timestamp, gives N ranges that each grow at their own end. Google suggests N equal to the number of nodes you expect. With 4 shards this model uses at most 4 servers, and reading by time means reading 4 ranges.

## Try it

1. Press play at the defaults: timestamp-first key, 10,000 writes a second, 4000 processing units. **Delayed writes per second** reads 6500 and **Busiest server share** 100%.
2. Set **Compute capacity** to 8000. **Delayed writes per second** still reads 6500 and **Idle servers** 7 of 8.
3. Set **Key design** to UUID version 4. **Delayed writes per second** reads 0 and **Busiest server** 1250/s.
4. Set **Key design** to ShardId, 4 shards. **Idle servers** reads 4 of 8 and **Busiest server** 2500/s.

## Sources

- [Schema design best practices (Spanner docs)](https://docs.cloud.google.com/spanner/docs/schema-design): a monotonically increasing or decreasing first key part sends all inserts to one split and one server; UUID version 4, bit-reversed values, swapped key order and a ShardId hash modulo N, with N equal to the expected number of nodes, spread writes
- [Schemas overview (Spanner docs)](https://docs.cloud.google.com/spanner/docs/schema-and-data-model): rows are stored in primary key order; splits hold ranges of contiguous rows and move between servers; load-based splitting; interleaved child rows are stored with their parent row
- [Compute capacity, nodes and processing units (Spanner docs)](https://docs.cloud.google.com/spanner/docs/compute-capacity): 1000 processing units equal 1 node; steps of 100 below one node; one server task per zone for each 1000 processing units; 10 TiB of data per node
- [Performance overview (Spanner docs)](https://docs.cloud.google.com/spanner/docs/performance): each node of a regional instance provides a peak of about 22,500 reads or 3,500 writes a second at 100% CPU for 1 KB rows, and throughput scales linearly with compute capacity
- [Split statistics (Spanner docs)](https://docs.cloud.google.com/spanner/docs/introspection/hot-split-statistics): CPU_USAGE_SCORE of 50 is warm and 100 is hot; UNSPLITTABLE_REASONS such as MOVING_HOT_SPOT; the SPANNER_SYS.SPLIT_STATS_TOP_MINUTE view
- [CPU utilization metrics (Spanner docs)](https://docs.cloud.google.com/spanner/docs/cpu-utilization): recommended maximum of 65% high-priority CPU for regional instances
- [Primary key default values management (Spanner docs)](https://docs.cloud.google.com/spanner/docs/primary-key-default-value): NEW_UUID() defaults, IDENTITY columns and bit-reversed sequences
- [Life of Spanner Reads & Writes (Spanner docs)](https://docs.cloud.google.com/spanner/docs/whitepapers/life-of-reads-and-writes): the API layer looks up the split that owns a key and sends the write to that split's leader, which replicates it to a majority
- [Troubleshoot Spanner deadline exceeded errors (Spanner docs)](https://docs.cloud.google.com/spanner/docs/deadline-exceeded): monotonically increasing columns limit the splits Spanner can use, and the bottleneck can end in timeouts
- [Spanner: TrueTime and external consistency (Spanner docs)](https://docs.cloud.google.com/spanner/docs/true-time-external-consistency): external consistency, the guarantee that transactions behave as if they ran one after another
