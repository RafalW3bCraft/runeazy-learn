## Overview

A clustered cache can move hash slots to rebalance capacity or add nodes. Clients may keep an old slot map while keys move. The migration protocol and redirect handling let compatible clients find the data during this transition.

## How it works

- **Mechanism:** A source slot enters a migrating state and a destination imports it while keys transfer. ASK is a temporary redirect during migration; MOVED tells a client about slot ownership. The example moves three same-slot keys and keeps one logical owner per key, then publishes the destination as final owner.
- **Worked example:** Three example keys share one moving slot. Before migration they exist at the source; after each move they exist at the destination. A stale client can be redirected with ASK during the move, while the final owner map is updated when the slot is complete. This example keeps one logical copy of each key.
- **Operational decisions:** Use cluster-aware clients and test redirected commands, retries and multi-key operations. Monitor migration load and stop conditions so rebalancing does not overwhelm the serving nodes. Live resharding does not mean every command is guaranteed uninterrupted under every failure, and cross-slot operation rules still apply.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
keys: [{tenant-a}:one, {tenant-a}:two, {tenant-a}:three]
slot-state: source=MIGRATING, destination=IMPORTING
partial-move: ASK for migrated keys via stale source
complete: publish destination owner, then MOVED for stale clients
```

## Try it

1. Press play at the defaults. With Keys migrated to destination = 0, the Keys still at source reading is 3.
2. Migrate two of the three keys. With Keys migrated to destination = 2, the Keys still at source reading is 1.
3. Migrate the final key. With Keys migrated to destination = 3, the Keys still at source reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Cluster specification](https://valkey.io/topics/cluster-spec/)
