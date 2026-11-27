## Overview

A node cannot see that another node has crashed. It can only see that nothing has arrived for a while, and a crash, a long garbage-collection pause and a dropped network link all look the same from outside. Apache Cassandra decides with a phi accrual failure detector: every node records when each peer's gossip heartbeats arrive and turns the current silence into a number, phi, that grows the longer the silence lasts compared with the usual gap. Here node 10.0.0.12 is healthy but stops for a 20 s JVM pause. Its phi reaches 8.7, above the default phi_convict_threshold of 8, so the other nodes mark it DOWN although nothing is broken.

## How it works

- **Silence is all a detector sees:** Cassandra nodes gossip once a second, and each gossip exchange carries every node's heartbeat counter. A node that stops answering might have crashed, be paused for garbage collection, be swapping, or be behind a broken link. The detector cannot tell which; it can only decide how long a silence is too long. Any choice either waits longer before acting on a real crash or sometimes suspects a healthy node.
- **Phi measures how surprising the silence is:** Each node keeps a window of the last 1,000 heartbeat intervals per peer. Cassandra treats the intervals as exponentially distributed, so phi = (silence / mean interval) / ln 10, the log10 of how unlikely so long a silence would be from a live peer. With heartbeats about once a second, 20 s of silence gives phi 8.7; 1 s gives 0.4. Because phi is scaled by the mean, a peer that is normally heard from every 2 s has phi 4.3 after the same 20 s.
- **The threshold trades speed for false suspicion:** A peer is convicted when phi exceeds phi_convict_threshold, 8 by default in cassandra.yaml. With a 1 s mean that is 18.4 s of silence; at 12 it is 27.6 s. A lower threshold reacts faster to a real crash but marks more paused or briefly cut-off nodes DOWN. DataStax’s Cassandra documentation suggests 10 to 12 for unstable networks; fix long GC pauses rather than tuning around them.
- **A wrong DOWN costs hints, not data:** Being marked DOWN changes routing, not ownership. Coordinators stop sending it requests and store hints for the writes it misses (for up to max_hint_window, 3 hours by default), drivers send reads elsewhere, and a QUORUM write still succeeds on the other two replicas. When its next heartbeat arrives it is marked UP and the hints are replayed. A detector's verdict is a suspicion: anything that needs one owner at a time, such as a lock or a leader, needs a lease or consensus on top.

## Try it

1. Press play at the defaults: a 20 s pause and a convict threshold of 8. Writes reach node 10.0.0.11, heartbeats keep arriving from 10.0.0.13 and 10.0.0.12 stops answering. **Phi** reads 8.7 and **Down** reads 1.
2. Set **Convict threshold** to 12 and keep **Pause seconds** at 20. **Phi** stays at 8.7, but **Down** falls to 0 and **Convict s** rises to 27.6.
3. Set **Pause seconds** to 5 and **Convict threshold** to 8. **Phi** drops to 2.2 and **Down** to 0: the writes are acknowledged as usual.

## Sources

- [Hayashibara, Défago, Yared and Katayama: The phi accrual failure detector (SRDS 2004)](https://doi.org/10.1109/RELDIS.2004.1353004)
- [Apache Cassandra documentation: gossip and failure detection](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)
- [Apache Cassandra documentation: cassandra.yaml (phi_convict_threshold, max_hint_window)](https://cassandra.apache.org/doc/latest/cassandra/managing/configuration/cass_yaml_file.html)
- [Apache Cassandra source: FailureDetector.java](https://github.com/apache/cassandra/blob/trunk/src/java/org/apache/cassandra/gms/FailureDetector.java)
- [Akka documentation: phi accrual failure detector](https://doc.akka.io/libraries/akka-core/current/typed/failure-detector.html)
