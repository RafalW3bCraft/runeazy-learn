## Overview

The **CAP theorem** says a distributed database cannot promise all three of consistency, availability and partition tolerance at the same time. When the network between nodes breaks, it has to give up one of the first two.

This matters because every system spread across machines or regions will face network failures. Knowing what your database does in that moment tells you whether users see errors or see out-of-date data.

## How it works

- **Consistency (C):** every read sees the most recent write, as if there were only one copy of the data. This is linearizability, not the C in ACID.
- **Availability (A):** every request to a working node gets a non-error response, even if some nodes cannot reach each other.
- **Partition tolerance (P):** the system keeps running when messages between nodes are lost or delayed.
- **The real choice:** networks do fail, so P is not optional. During a partition you choose: refuse some requests to stay consistent (CP), or answer them and risk different nodes disagreeing (AP).
- **PACELC:** even with no partition (Else), there is a trade-off between Latency and Consistency, because waiting for other nodes to confirm takes time. Few real systems are purely CP or AP. Many let you choose per operation, and CAP says nothing about slow nodes or the partial failures in between.
- **Eventual consistency:** AP systems let nodes diverge, then sync up after the partition heals. Conflicts are resolved with rules like last-write-wins, version vectors, or app-specific merges. Last-write-wins is simple but silently throws away the losing writes.

## Real world

ZooKeeper and etcd are CP. They use a majority quorum, so the side of a partition without a majority stops accepting writes. That is why they are used for leader election and configuration, where a wrong answer is worse than no answer.

Cassandra and DynamoDB lean AP. Cassandra lets you tune consistency per query (for example ONE vs QUORUM), and DynamoDB offers eventually consistent reads by default with strongly consistent reads as an option.

## Try it

1. Watch the normal flow. Yellow **Read** and pink **Write** packets go to the nearest node, and blue **Sync between nodes** packets copy each write across. **Nodes agree?** says Yes.
2. Leave **During a partition** on **CP · refuse writes** and turn on **Cut the network (partition)**. Writes turn red (**Refused / lost**) and the refused count in **Writes ok · refused** climbs. Reads still succeed, and **Nodes agree?** stays Yes.
3. Turn the partition off, switch to **AP · accept writes**, and cut the network again. Writes now succeed, but the blue sync packets turn red at the cut. Watch **Version** on the two nodes drift apart and **Nodes agree?** change to No.
4. Turn off **Cut the network (partition)**. The nodes exchange sync packets and both jump to the higher version (newest wins). **Nodes agree?** goes back to Yes, but the writes from the side with the lower version were overwritten.

## Sources

- [DeCandia et al., Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)](https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html): an always writeable store for the shopping cart; well over 3 million checkouts in a day; typical N of 3 and (N,R,W) of (3,2,2); vector clocks with the Sx, Sy, Sz example; sloppy quorum; reconciled carts never lose an add, but deleted items can resurface; 99.94% of requests saw exactly one version over 24 hours, extra versions mostly from concurrent writers
- [Google Cloud, Inside Cloud Spanner and the CAP Theorem (15 February 2017)](https://cloud.google.com/blog/products/databases/inside-cloud-spanner-and-the-cap-theorem): during partitions Spanner chooses consistency and forfeits availability; technically a CP system
- [etcd FAQ (v3.5)](https://etcd.io/docs/v3.5/faq/): a majority of members must agree on updates; the majority side of a partition continues
- [Cassandra: Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html), [Hints](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html) and [DynamoDB read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html): per-operation consistency levels such as ONE and QUORUM; last write wins with per-column timestamps; hints for down or timed-out replicas, write_request_timeout 2 s, max_hint_window 3 h; eventually consistent reads by default, strongly consistent reads optional
