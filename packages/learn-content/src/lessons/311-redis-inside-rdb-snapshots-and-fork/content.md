## Overview

A background RDB snapshot can use a child process to serialize a consistent view while the parent continues handling work. Copy-on-write initially shares memory pages, but later writes can make the combined memory footprint grow. Background work is not free of foreground effects.

## How it works

- **Shared and copied pages:** The example preserves four original page identities for the snapshot child. A parent write replaces a page identity, so the original must remain while the child needs it. The resulting extra-page count comes from unique references across parent and child; it is not a measurement of operating-system fork latency or allocator RSS.
- **Worked example:** The parent and snapshot child initially share four page identities. Two parent writes allocate two new pages while the child keeps the original versions, producing two extra pages. When the child no longer retains them, those old references disappear. Real fork cost also includes page tables and allocator effects.
- **Operational decisions:** Plan headroom for write activity during snapshotting and monitor persistence errors and latency. Forking also has page-table and scheduling costs, and write patterns determine copy-on-write exposure. Validate the produced snapshot and recovery path rather than treating a child exit alone as proof of usable backup data.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
child: [p0,p1,p2,p3]
parent after two writes: [new0,new1,p2,p3]
unique retained pages: 6
extra pages while child retains originals: 2
```

## Try it

1. Press play at the defaults. With Distinct parent pages modified = 2, Snapshot child still references old pages = On, the Extra fork pages reading is 2.
2. Finish the snapshot child before these writes. With Distinct parent pages modified = 2, Snapshot child still references old pages = Off, the Extra fork pages reading is 0.
3. Modify all four pages while the child remains. With Distinct parent pages modified = 4, Snapshot child still references old pages = On, the Extra fork pages reading is 4.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Persistence](https://valkey.io/topics/persistence/)
