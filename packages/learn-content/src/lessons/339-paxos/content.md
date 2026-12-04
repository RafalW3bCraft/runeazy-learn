## Overview

Paxos lets a group of machines choose one value even when messages are delayed or lost, machines crash and two of them try to decide at once. Leslie Lamport's Paxos Made Simple describes it with proposers, acceptors and learners in two phases, and any majority of acceptors is enough. Apache Cassandra runs one Paxos instance per partition for every lightweight transaction. Here two booking requests race for seat 12A: Alice's coordinator got her insert accepted by two of three replicas at ballot 4 and then stalled, and Bob's coordinator now runs ballot 5. Whether Bob's ballot keeps Alice decides whether the seat is sold twice.

## How it works

- **Phase 1: prepare and promise:** A proposer picks a ballot number higher than any it has used and sends prepare(5) to the acceptors. Each acceptor that has not promised a higher ballot promises never to accept anything below 5, persists that promise, and replies with the highest-ballot proposal it has already accepted, if any. Replica 2 answers with ballot 4, value Alice; replica 3 with nothing. Two promises out of three are a majority.
- **Phase 2: accept and choose:** The proposer sends accept(5, value) and each acceptor accepts unless it has promised a higher ballot. A value is chosen once a majority has accepted it at the same ballot; learners, and in Cassandra the commit round, then spread the decision. Here Alice was already chosen at ballot 4, because replicas 1 and 2 accepted it, even though no one has been told yet.
- **Keep the highest accepted value:** In phase 2 the proposer must propose the value of the highest-ballot proposal reported in phase 1, and may use its own value only if none was reported. Any two majorities share an acceptor, so a chosen value is always reported to the next proposer and carried forward. With the rule on, ballot 5 proposes Alice and Bob's insert returns applied false: 0 conflicts. With it off, two accepts of Bob at ballot 5 choose a second value: 1 conflict, the seat sold twice.
- **Duelling proposers and Multi-Paxos:** Paxos is always safe but not always live: two proposers can keep pre-empting each other with ever higher ballots. Systems elect a distinguished proposer, a leader, which can skip phase 1 for a run of instances; that is Multi-Paxos, used by Google's Chubby lock service and described in Paxos Made Live. Raft builds the same idea around a leader and a log. Cassandra does not elect a leader, so contended lightweight transactions retry and time out; its original implementation needs four round trips, and Cassandra 4.1 added paxos_variant v2 to reduce them.

## Try it

1. Press play at the defaults: 2 phase 2 accepts, adopt prior value On. Coordinator B prepares ballot 5, replica 2 reports Alice at ballot 4, B proposes Alice again, replicas 1 and 2 accept, and Bob gets applied false. **Conflicts** reads 0.
2. Set **Adopt prior value** to Off and keep **Phase 2 accepts** at 2. B now proposes Bob, two replicas accept 5:B, and **Conflicts** rises to 1.
3. Set **Phase 2 accepts** to 1 with **Adopt prior value** still Off. **Conflicts** falls back to 0.

## Sources

- [Paxos Made Simple, Leslie Lamport (01 Nov 2001)](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf): proposers, acceptors and learners; phase 1 prepare and promise, phase 2 accept with the value of the highest-numbered reported proposal; majorities; acceptors persist state before replying; distinguished proposer for progress and running phase 1 for many instances at once
- [StorageProxy.java, Apache Cassandra 4.0](https://raw.githubusercontent.com/apache/cassandra/cassandra-4.0/src/java/org/apache/cassandra/service/StorageProxy.java): lightweight transactions are Paxos without leader election among the key's replicas; timeUUID ballots; prepare, read, accept and commit; SERIAL or LOCAL_SERIAL; the current row returned when the condition fails
- [SystemKeyspace.java, Apache Cassandra 4.0](https://raw.githubusercontent.com/apache/cassandra/cassandra-4.0/src/java/org/apache/cassandra/db/SystemKeyspace.java): system.paxos stores in-progress ballot and accepted proposal
- [cassandra.yaml, Apache Cassandra 4.1](https://raw.githubusercontent.com/apache/cassandra/cassandra-4.1/conf/cassandra.yaml): paxos_variant v1 (default, 4 round trips for a write) and v2 (2 for a write); cas_contention_timeout
- [CEP-14: Paxos Improvements (last updated Jul 13, 2022)](https://cwiki.apache.org/confluence/display/CASSANDRA/CEP-14%3A+Paxos+Improvements): four to fewer round trips, reduced contention, released in 4.1
- [Guarantees | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/architecture/guarantees.html): lightweight transactions are linearizable and implemented with Paxos
- [Data Manipulation | Apache Cassandra Documentation](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html): IF NOT EXISTS and IF conditions use Paxos at a non-negligible cost
- [Paxos Made Live - An Engineering Perspective (June 26, 2007)](https://static.googleusercontent.com/media/research.google.com/en//archive/paxos_made_live.pdf): a typical Chubby cell has five replicas and one master; Multi-Paxos; disk corruption, master leases, snapshots, testing
- [Spanner: Google's Globally-Distributed Database (OSDI 2012)](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf): Spanner replicates each tablet with Paxos
- [Raft Consensus Algorithm](https://raft.github.io/): Raft is a consensus algorithm equivalent to Paxos in fault tolerance, with a log on each server
- [My TLA+ Home Page](https://lamport.azurewebsites.net/tla/tla.html): TLA+ is a modelling language checked with the TLC model checker
- [Jepsen README](https://raw.githubusercontent.com/jepsen-io/jepsen/main/README.md): Jepsen tests run operations while a nemesis introduces faults
