## Overview

A consistency model says which values a read may return given the writes before it. Linearizability, the strongest common one, makes the system behave like a single copy: once a write succeeds, every later read sees it. Weaker models allow stale reads in exchange for lower latency and staying available when copies disagree. Apache Cassandra lets you choose per query: a cart service writes cart c-42 to a keyspace with three replicas, and the consistency levels on the write and on the read decide whether reading it straight back can return the old version.

## How it works

- **Consistency levels count replicas:** With replication factor 3, a write at ONE succeeds after one replica acknowledges it, QUORUM after two and ALL after three; the coordinator still sends it to all three. A read at ONE asks one replica, QUORUM two, ALL three, and returns the newest timestamp among the answers. If R + W is greater than 3, every read set overlaps every write set, so a read after a successful write sees it. At ONE and ONE, 2 of 3 reads made just after the write return version 7.
- **Replicas converge later:** Every replica eventually applies the write. If one was down, the coordinator keeps a hint and replays it when the node returns (for up to max_hint_window, 3 hours by default). A read that sees different versions repairs the stale replicas, and nodetool repair compares whole token ranges with Merkle trees. That is eventual consistency: no promise about when, only that copies converge once writes stop.
- **Session guarantees are per client:** Read your writes says a client always sees its own successful writes; monotonic reads says a client never sees an older value after a newer one. At ONE and ONE neither holds: the cart service can write version 12, read 12 from replica 1 and then read 7 from replica 3. QUORUM writes with QUORUM reads give both, because every read reaches a replica the write reached.
- **Stronger levels cost availability:** ALL fails with an Unavailable error as soon as one replica is down; QUORUM keeps working with one of three down; ONE with two. Higher levels also wait for slower replicas, so tail latency grows. Even QUORUM and QUORUM is not linearizable: a write that times out may still be applied on one replica and appear later, and concurrent writes are resolved by timestamp. For compare-and-set, Cassandra offers lightweight transactions, IF conditions run with Paxos at the SERIAL level.

## Try it

1. Press play at the defaults: read level ONE, write level ONE. The cart service writes version 12, the coordinator sends it to all three replicas, and only replica 1 acknowledges in time. Reads asking replicas 2 and 3 come back with version 7. **Stale reads** reads 2 and **R + W** reads 2.
2. Set **Read level** to QUORUM and **Write level** to QUORUM. **R + W** reads 4 and **Stale reads** falls to 0.
3. Set **Read level** to ONE and **Write level** to ALL. **Stale reads** stays at 0 with **R + W** at 4.

## Sources

- [Dynamo | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html): consistency levels ONE, TWO, THREE, QUORUM, ALL, LOCAL_QUORUM, EACH_QUORUM, LOCAL_ONE; writes always sent to all replicas regardless of level; W + R > RF; hinted handoff, read repair and Merkle-tree anti-entropy repair
- [Hints | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html): max_hint_window defaults to 3h; hints are replayed when the replica returns
- [Read repair | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/read_repair.html): the coordinator repairs stale replicas involved in a read; blocking read repair gives monotonic quorum reads; no read repair at ONE
- [Repair | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html): nodetool repair compares Merkle trees for common token ranges and sends the differences
- [Storage Engine | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/architecture/storage-engine.html): writes go to the commit log and the memtable
- [Guarantees | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/architecture/guarantees.html): lightweight transactions give linearizable consistency and are implemented with Paxos
- [native_protocol_v4.spec (Apache Cassandra)](https://raw.githubusercontent.com/apache/cassandra/trunk/doc/native_protocol_v4.spec): the serial phase of conditional updates runs at SERIAL or LOCAL_SERIAL
- [reference.conf (Java driver for Apache Cassandra 4.x)](https://raw.githubusercontent.com/apache/cassandra-java-driver/4.x/core/src/main/resources/reference.conf): default request consistency LOCAL_ONE
- [Retries (Java driver manual)](https://raw.githubusercontent.com/apache/cassandra-java-driver/4.x/manual/core/retries/README.md): Unavailable when too few live replicas; after a write timeout it is unknown whether the write was applied
- [frame.go (gocql driver)](https://raw.githubusercontent.com/apache/cassandra-gocql-driver/trunk/frame.go): gocql.One, gocql.Quorum and gocql.All consistency constants
- [Linearizability (Jepsen)](https://jepsen.io/consistency/models/linearizable): operations take effect atomically in real-time order
- [Read Your Writes (Jepsen)](https://jepsen.io/consistency/models/read-your-writes): a process's read observes its own earlier write
- [Monotonic Reads (Jepsen)](https://jepsen.io/consistency/models/monotonic-reads): a process's reads cannot go backwards
