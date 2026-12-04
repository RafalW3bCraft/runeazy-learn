## Overview

A quorum is a required set of acknowledgments, not a magic consistency switch. For three fixed replicas, choosing two writes and two reads forces their sets to intersect. The lesson separates that overlap guarantee from whether enough replicas are reachable.

## How it works

- **Set intersection:** For a fixed replica set of size N, any read set of size R intersects any write set of size W when R + W > N. The minimum overlap is max(0, R + W - N). The coordinator counts distinct replicas, so repeated replies from one replica cannot satisfy a quorum.
- **Availability:** A and B acknowledged v12. C still holds v11. A read requiring two replies can reconcile B and C and return v12. If only C replies before the deadline, that read times out. Lowering the threshold to one lets C return v11. Keep the write set, response order and deadline explicit when comparing policies.
- **Version selection:** An overlapping replica may have the completed write, but a reader must still recognize the appropriate version. Concurrent writes, failed writes and timestamp rules matter. The model displays guaranteed set overlap and does not claim to implement linearizable reads.
- **Failure boundaries:** The arithmetic assumes the same fixed replica set and ordinary read and write quorums. Sloppy quorums can substitute other nodes and break that intersection argument. Membership changes need a separate protocol so two groups do not independently believe they are the only replicas.

## Try it

1. Press play at the defaults. With Read acknowledgments R = 2, Write acknowledgments W = 2, the Guaranteed overlap reading is 1.
2. Set both acknowledgment counts to one. The read and write sets need not overlap.
3. Require all three write acknowledgments. Every one-replica read overlaps a completed three-replica write.

## Model limits

Three fixed replicas; this model shows set overlap, not concurrent versions, sloppy quorums or a linearizability proof.

## Sources

- [Dynamo: Amazon's Highly Available Key-value Store (DeCandia et al., SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): R and W with R + W > N give a quorum-like system, the common (3,2,2) configuration, higher W lowers availability, sloppy quorum on the first N healthy nodes with hinted handoff
- [Dynamo | Apache Cassandra Documentation](https://cassandra.apache.org/doc/stable/cassandra/architecture/dynamo): replication factor, ONE, QUORUM and ALL, W + R > RF makes quorums overlap
