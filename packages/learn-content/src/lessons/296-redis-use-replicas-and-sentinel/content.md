## Overview

Replication maintains a copy of a primary dataset, and Sentinel adds monitoring, discovery and failover coordination outside cluster mode. A working replica connection does not guarantee every acknowledged write is present there. Promotion and client reconnection need a complete operational policy.

## How it works

- **Detection and election:** Sentinel objective-down detection uses its configured quorum, while failover leadership requires majority authorization. With five Sentinels, a quorum of two can detect a problem without providing the three votes needed to authorize failover. An eligible replica must also exist; this example does not model all ranking and timeout conditions.
- **Worked example:** Five Sentinels use a down-detection quorum of two. A failover still needs majority authorization, so two can agree that a primary is down without electing an authorized failover leader. Three reachable agreeing Sentinels plus an eligible replica permit promotion in this simplified example.
- **Operational decisions:** Place monitors and replicas across intended failure domains and rehearse partitions, reconnects and returning former primaries. Decide the acceptable exposure to asynchronous replication loss. Monitor replication offsets and backlog coverage, and make clients use supported discovery rather than pinning a primary address forever.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
INFO replication
# Against a Sentinel endpoint:
SENTINEL GET-MASTER-ADDR-BY-NAME cache-main
SENTINEL CKQUORUM cache-main
```

## Try it

1. Press play at the defaults. With Sentinels agreeing and reachable = 3, An eligible replica is available = On, the Promoted replicas reading is 1.
2. Leave only two of five Sentinels reachable. With Sentinels agreeing and reachable = 2, An eligible replica is available = On, the Promoted replicas reading is 0.
3. Restore three Sentinels but remove the eligible replica. With Sentinels agreeing and reachable = 3, An eligible replica is available = Off, the Promoted replicas reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: High availability with Valkey Sentinel](https://valkey.io/topics/sentinel/)
