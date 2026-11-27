## Overview

Replicas drift apart. A node that is down longer than the hint window misses writes for good, and a dropped mutation leaves one copy behind. Comparing two replicas row by row would mean reading and sending everything. Apache Cassandra, following Amazon's Dynamo, compares Merkle trees instead: each replica hashes a token range into a tree, the trees are compared from the root down, and only the leaf ranges whose hashes differ are streamed. Here node 10.0.0.22 missed writes in 2 of the 8 leaves of a depth-3 tree: comparing the trees takes 7 hash comparisons, and 256 of the range's 1,024 partitions are streamed.

## How it works

- **A tree of hashes summarises a range:** For a repair, every replica of a token range reads its data for that range (a validation compaction) and builds a Merkle tree. Each leaf is the hash of the partitions in one slice of the range; each parent is the hash of its two children; the root summarises the whole range. Equal roots mean the replicas hold the same data, whatever its size, and only the trees travel to the coordinator.
- **Descend only where hashes differ:** The coordinator compares two trees from the root. Where two hashes match, everything below is equal and is skipped; where they differ, it compares both children. With the first 2 of 8 leaves different, that is 7 comparisons rather than 8 leaf checks. If every leaf differs the walk visits all 15 nodes of a depth-3 tree and saves nothing, and differences scattered across the range cost more than the same number next to each other.
- **A leaf streams whole:** The coordinator then tells replicas to stream each other the ranges of the differing leaves, and a leaf is the smallest unit. This range holds 1,024 partitions, so at depth 3 each leaf covers 128 and 2 differing leaves stream 256 partitions, even if only one row in each was wrong. Cassandra sizes trees from the estimated partition count up to a memory limit, so very large ranges overstream; subrange repair, as Cassandra Reaper runs it, keeps each tree's leaves small.
- **Repair inside gc_grace_seconds:** A delete writes a tombstone, which compaction may drop after gc_grace_seconds, 864000 (10 days) by default. A replica that missed the delete and is not repaired within that time still holds the row, and the next repair streams it back to the others: deleted data returns. Run repair over every range at least once per gc_grace_seconds, nodetool repair is incremental by default (use --full to compare everything), and schedule it rather than relying on people.

## Try it

1. Press play at the defaults: 2 differing leaves in a tree of depth 3. Nodetool starts the repair, both replicas send their trees back, and two streams flow to node 10.0.0.22. **Compared** reads 7 and **Streamed** reads 256.
2. Set **Differing leaves** to 8 and keep **Tree depth** at 3. **Compared** climbs to 15 and **Streamed** to 1024: the whole range.
3. Set **Differing leaves** to 2 and **Tree depth** to 5. **Compared** rises only to 11, and **Streamed** falls to 64.

## Sources

- [DeCandia et al.: Dynamo, Amazon's highly available key-value store (SOSP 2007), section 4.7](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Apache Cassandra documentation: repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html)
- [Apache Cassandra documentation: Dynamo architecture and anti-entropy](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)
- [Apache Cassandra documentation: compaction and tombstones (gc_grace_seconds)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/index.html)
- [Cassandra Reaper](https://cassandra-reaper.io/)
