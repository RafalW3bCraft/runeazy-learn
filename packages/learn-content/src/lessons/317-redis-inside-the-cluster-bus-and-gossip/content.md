## Overview

Cluster nodes exchange membership and health information over a cluster bus in addition to serving client commands. Repeated peer exchanges can spread information without a single broadcast coordinator. That dissemination alone does not establish a consensus decision or prove a node is dead.

## How it works

- **Versioned propagation:** The example forwards one monotonically versioned membership update around four peers in logical rounds. A round uses the informed set from its beginning, keeping propagation one hop at a time. It models dissemination only, without reproducing cluster failure reports, configuration epochs or election rules.
- **Worked example:** Four peers form a directed ring in the example, with peer zero initially holding membership version two. A round forwards the known update one hop from each informed peer. Three rounds reach all four; one reaches two, and isolating peer three prevents it learning the update. Dissemination is not a consensus proof.
- **Operational decisions:** Separate client-port reachability from bus connectivity when troubleshooting. Understand cluster metadata, ownership epochs and failover authorization as additional mechanisms. An isolated peer cannot learn updates through a missing path, and a successful gossip exchange does not make every data replica current.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
peer-0 begins with membership version 2
round 1: [0,1]
round 2: [0,1,2]
round 3: [0,1,2,3]
partition peer-3: dissemination stops at the reachable component
```

## Try it

1. Press play at the defaults. With Logical gossip rounds = 3, Isolate peer three = Off, the Peers with the update reading is 4.
2. Run only one round. With Logical gossip rounds = 1, Isolate peer three = Off, the Peers with the update reading is 2.
3. Run three rounds with peer three isolated. With Logical gossip rounds = 3, Isolate peer three = On, the Peers with the update reading is 3.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Cluster specification](https://valkey.io/topics/cluster-spec/)
