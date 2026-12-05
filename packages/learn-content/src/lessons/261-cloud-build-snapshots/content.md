## Overview

A block snapshot preserves a point-in-time reference to disk contents. Copy-on-write or related sharing can make initial creation cheap, while later writes retain old and new data. A snapshot is not free over its full lifetime and is not automatically an application-consistent backup.

## How it works

- **Mechanism:** The example gives the original disk four immutable block identities. A snapshot references those identities while live overwrites allocate new ones. Unique storage is counted across both reference sets, and deleting the snapshot releases only old blocks no longer needed by the live disk.
- **Worked example:** The original disk contains four immutable block identities. The snapshot retains them while live overwrites allocate new identities. Two overwrites retain six unique blocks; four retain eight. Removing the snapshot releases old blocks no longer referenced, leaving four live blocks.
- **Operational decisions:** Coordinate guest file-system and application state when consistency requires it. Account for retention growth, clone dependencies and deletion behavior. Keep independent recovery copies according to the threat model; a snapshot sharing the same storage failure domain may fail alongside the original volume.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
snapshot: [base-0, base-1, base-2, base-3]
live-after-two-writes: [new-0, new-1, base-2, base-3]
unique-retained-blocks: 6
initial-reference-creation-is-not-lifetime-zero-cost
```

## Try it

1. Press play at the defaults. With Distinct blocks overwritten = 2, Delete the retained snapshot = Off, the Retained unique blocks reading is 6.
2. Overwrite all four live blocks. With Distinct blocks overwritten = 4, Delete the retained snapshot = Off, the Retained unique blocks reading is 8.
3. Delete the snapshot after all four overwrites. With Distinct blocks overwritten = 4, Delete the retained snapshot = On, the Retained unique blocks reading is 4.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Ceph docs: Snapshots](https://docs.ceph.com/en/latest/rbd/rbd-snapshot/)
