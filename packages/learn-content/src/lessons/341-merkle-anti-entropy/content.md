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

- [Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007), section 4.7 Handling permanent failures: Replica synchronization](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): a Merkle tree per key range, leaves hash individual keys, parents hash children, compare roots and descend only where hashes differ
- [Repair | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html): repair compares Merkle trees for common token ranges and streams differences; incremental repair is the default, --full repairs everything; repair often enough that gc grace never expires on unrepaired data
- [Tombstones | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/compaction/tombstones.html): gc_grace_seconds defaults to 864000 seconds (ten days); a replica that missed a delete can bring the data back as a zombie
- [ValidationManager.java (Apache Cassandra, trunk)](https://raw.githubusercontent.com/apache/cassandra/trunk/src/java/org/apache/cassandra/repair/ValidationManager.java): validation compaction builds trees sized from the estimated partition count, capped by the memory budget
- [cassandra.yaml, Apache Cassandra 4.1](https://raw.githubusercontent.com/apache/cassandra/cassandra-4.1/conf/cassandra.yaml): repair_session_space limits Merkle tree memory; small trees over-stream, so raise it or use subrange repair
- [SyncTask.java](https://raw.githubusercontent.com/apache/cassandra/trunk/src/java/org/apache/cassandra/repair/SyncTask.java) and [RepairSession.java](https://raw.githubusercontent.com/apache/cassandra/trunk/src/java/org/apache/cassandra/repair/RepairSession.java) (Apache Cassandra, trunk): "range(s) out of sync", "are consistent" and "Received merkle tree" log lines
- [Repair.java, nodetool (Apache Cassandra, trunk)](https://raw.githubusercontent.com/apache/cassandra/trunk/src/java/org/apache/cassandra/tools/nodetool/Repair.java): -st, -et and --full options
- [Adding, replacing, moving and removing nodes | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/topo_changes.html): replacing a dead node with -Dcassandra.replace_address_first_boot
- [Deletes and tombstones (DataStax Enterprise 6.8)](https://docs.datastax.com/en/dse/6.8/architecture/database-internals/about-deletes.html): a node down longer than the grace period must be wiped and replaced
- [Reaper for Cassandra repairs | K8ssandra](https://docs.k8ssandra.io/components/reaper/): Reaper splits repairs into evenly sized token subranges (segments) and schedules them
- [Reaper: Easy Repair Management for Apache Cassandra](https://cassandra-reaper.io/): Reaper schedules and runs Cassandra repairs
- [Active Anti-Entropy (Riak KV documentation)](https://docs.riak.com/riak/kv/latest/learn/concepts/active-anti-entropy/index.html): Riak AAE exchanges Merkle tree hashes and compares level by level
- [RFC 6962: Certificate Transparency](https://www.rfc-editor.org/rfc/rfc6962): logs use a binary Merkle Hash Tree for efficient auditing
