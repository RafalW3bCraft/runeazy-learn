## Overview

Sentinel separates observations about primary availability from authority to coordinate a failover. Several monitors must cooperate despite delayed messages and partial connectivity. Promotion also requires an eligible replica and must be followed by reconfiguration and client discovery.

## How it works

- **Detection and election:** A monitor can mark subjective down from its own observations, while objective-down state uses the configured quorum. Authorizing a failover leader requires a majority. The five-Sentinel example isolates that distinction and deliberately treats replica eligibility as an input rather than implementing the complete ranking algorithm.
- **Worked example:** Five Sentinels use a down-detection quorum of two. A failover still needs majority authorization, so two can agree that a primary is down without electing an authorized failover leader. Three reachable agreeing Sentinels plus an eligible replica permit promotion in this simplified example.
- **Operational decisions:** Check monitor placement, quorum, reachable majority and replica state when failover does not proceed. Rehearse partitions and verify how the returning old primary is handled. Sentinel uses asynchronous replication and cannot guarantee that every acknowledged write survives promotion; lease-style safety assumptions must not be invented for this protocol.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
Sentinels: 5
objective-down quorum: 2
failover authorization majority: 3
eligible replica: required
authorize -> select -> promote -> reconfigure -> clients rediscover
```

## Try it

1. Press play at the defaults. With Sentinels agreeing and reachable = 3, An eligible replica is available = On, the Promoted replicas reading is 1.
2. Leave only two of five Sentinels reachable. With Sentinels agreeing and reachable = 2, An eligible replica is available = On, the Promoted replicas reading is 0.
3. Restore three Sentinels but remove the eligible replica. With Sentinels agreeing and reachable = 3, An eligible replica is available = Off, the Promoted replicas reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: High availability with Valkey Sentinel](https://valkey.io/topics/sentinel/)
