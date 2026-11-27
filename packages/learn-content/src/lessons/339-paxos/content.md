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

- [Leslie Lamport, Paxos Made Simple (2001)](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf)
- [Apache Cassandra CQL: conditional statements (lightweight transactions)](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml.html)
- [CEP-14: Paxos improvements (Cassandra 4.1)](https://cwiki.apache.org/confluence/display/CASSANDRA/CEP-14%3A+Paxos+Improvements)
- [Chandra, Griesemer, Redstone, Paxos Made Live (Google, 2007)](https://research.google/pubs/paxos-made-live-an-engineering-perspective/)
