## Overview

Bugs in distributed systems hide in rare orderings of messages, crashes and timeouts that ordinary tests never produce. Two techniques find them. Deterministic simulation, as FoundationDB does it, runs the whole cluster in one process on simulated time and network, driven by a single seed, so any failure can be replayed exactly. Jepsen-style testing records a history of client operations while faults are injected and asks a checker whether that history is linearizable. Here a seeded simulator tests a three-replica Raft key-value store, like etcd: the workload writes x = 1 to 6 and reads after each write, the leader is crashed at a moment the seed picks, and a checker judges the history. You can introduce a real class of bug, acknowledging a write before a majority has it.

## How it works

- **Deterministic simulation:** all time, network delivery and randomness come from one seed. The same seed and code replay the same run, so a failure found once can be studied step by step.
- **Fault injection:** the simulator crashes the leader at a seeded moment. Seed 8 crashes it at write 5, before that write's append reaches a follower.
- **Histories and checkers:** every operation is recorded as ok, or info when the outcome is unknown. The checker flags a read older than an acknowledged write; with the bug, seed 8's read after write 5 returns x=4.
- **A bug needs a fault:** with no faults all 20 seeds pass even with the bug; with crashes 10 of 20 fail. Correct code fails none.
- **Many seeds, then replay:** run many seeds to search, keep the failing ones as regression tests, and replay a failing seed to debug it.

## Try it

1. Press play at the defaults: correct code, leader crashes, seed 7. The leader crashes at write 4, replica 2 takes over and every read returns the latest acknowledged value. **Violations** reads 0 and **Failing seeds** 0/20.
2. Turn on **Ack before quorum (bug)**. Seed 7 still passes: its append reached a follower before the crash. But **Failing seeds** reads 10/20.
3. Set **Seed** to 8. Write 5 is acknowledged, replica 1 crashes before replicating it, and the next read returns x=4. The checker logs :valid? false and **Violations** reads 1.
4. Set **Fault injection** to No faults. Every write replicates, every read is fresh, and **Failing seeds** reads 0/20 although the bug is still on.
5. Set **Fault injection** to Crash the leader and turn off **Ack before quorum (bug)**, keeping seed 8. The same crash at write 5 now gives the client a timeout instead of ok, and the read of x=4 is legal. **Violations** reads 0.

## Sources

- [Zhou et al., FoundationDB: A Distributed Unbundled Transactional Key Value Store (SIGMOD '21, June 2021)](https://www.foundationdb.org/files/fdb-paper.pdf): simulator built before the database, whole cluster in one process, Flow actors, nondeterminism abstracted, fault injection, buggification, extreme stability
- [Simulation and Testing (FoundationDB documentation)](https://apple.github.io/foundationdb/testing.html): deterministic simulation of a whole cluster in a single-threaded process, perfect repeatability
- [Distributed Systems Safety Research (Jepsen)](https://jepsen.io/): Jepsen safety testing library and published analyses of individual systems
- [jepsen-io/knossos (GitHub)](https://github.com/jepsen-io/knossos): checks whether a history is linearizable against a model; :info operations have unknown outcome
- [Kingsbury and Alvaro, Elle: Inferring Isolation Anomalies from Experimental Observations (arXiv, March 2020)](https://arxiv.org/abs/2003.10554): infers isolation anomalies from dependency graphs of observed transactions
