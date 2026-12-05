## Overview

Ceph RBD presents block images backed by objects distributed across a Ceph cluster. A VM sees a disk while the storage service handles placement and redundancy. Acknowledgment policy and the health of the relevant placement group determine whether operations can proceed.

## How it works

- **Mechanism:** RBD images are striped into objects whose placement and protection follow pool configuration. A replicated pool maintains several copies, while min_size affects whether degraded I/O is permitted. The example uses one three-copy placement group and a simple availability check, omitting peering and other health prerequisites.
- **Worked example:** One replicated placement group has three copies and a configured minimum of two for the illustrated write. One failed OSD leaves two copies and permits it; two failures leave only one. Lowering the minimum changes availability and durability exposure rather than restoring the missing copies.
- **Operational decisions:** Design CRUSH failure domains, capacity and network budgets for recovery as well as normal I/O. Monitor degraded placement groups and recovery traffic. Lowering a minimum can expose data to further failures; it does not recreate missing copies or establish a safe universal operational response.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
image -> objects -> replicated pool
example-size: 3 copies
example-min_size: 2
healthy-after-one-OSD-loss: 2 copies
actual-I/O-also-requires: healthy placement-group state
```

## Try it

1. Press play at the defaults. With Unavailable replica OSDs = 1, Illustrated pool min_size = 2, the Write admitted reading is 1.
2. Lose two of the three replica OSDs. With Unavailable replica OSDs = 2, Illustrated pool min_size = 2, the Write admitted reading is 0.
3. Allow one available copy for this degraded example. With Unavailable replica OSDs = 2, Illustrated pool min_size = 1, the Write admitted reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Ceph docs: Ceph Block Device](https://docs.ceph.com/en/latest/rbd/)
