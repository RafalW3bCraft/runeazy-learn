## Overview

Sentinel monitors a primary and replicas and coordinates failover when the primary is judged unavailable. Detection and promotion authority are separate conditions. A managed platform must also route clients to the newly chosen primary and handle asynchronous replication loss.

## How it works

- **Mechanism:** A configured quorum establishes objective down state, while failover leader authorization needs a majority of Sentinels. With five monitors, a down quorum of two does not itself provide the three votes needed for majority authorization. The example also requires an eligible replica and omits protocol timing.
- **Worked example:** Five Sentinels use a down-detection quorum of two. A failover still needs majority authorization, so two can agree that a primary is down without electing an authorized failover leader. Three reachable agreeing Sentinels plus an eligible replica permit promotion in this simplified example.
- **Operational decisions:** Place Sentinels across appropriate failure domains, test partitions and verify client discovery. Account for writes that were acknowledged but not replicated before promotion. Sentinel is not a strong consistency layer; application retries and the handling of a returning former primary need deliberate testing.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
Sentinels: 5
down-detection-quorum: 2
majority-for-failover: 3
additional-prerequisite: eligible replica
client-action: discover and reconnect to the authorized primary
```

## Try it

1. Press play at the defaults. With Sentinels agreeing and reachable = 3, An eligible replica is available = On, the Promoted replicas reading is 1.
2. Leave only two of five Sentinels reachable. With Sentinels agreeing and reachable = 2, An eligible replica is available = On, the Promoted replicas reading is 0.
3. Restore three Sentinels but remove the eligible replica. With Sentinels agreeing and reachable = 3, An eligible replica is available = Off, the Promoted replicas reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: High availability with Valkey Sentinel](https://valkey.io/topics/sentinel/)
