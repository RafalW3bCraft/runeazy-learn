## Overview

A cloud fleet upgrade changes software while customer workloads continue to depend on it. Compatibility, workload placement, capacity and rollback shape the safe sequence. Host updates and control-plane updates need different procedures even when they share one release label.

## How it works

- **Mechanism:** Prepare replacements, verify compatibility, drain or migrate eligible work and change authority through a guarded cutover. The example models one writer or serving endpoint with a ready replacement and an old-instance fencing condition. It exposes a gap when the old instance stops before the replacement is ready.
- **Worked example:** The old writer starts available. Stopping it before a candidate is ready creates an interruption. The guarded replacement promotes only when the candidate is ready and the old writer is fenced, restoring one writable endpoint.
- **Operational decisions:** Use canaries and bounded batches, preserve spare capacity and observe customer effects between stages. Live migration is possible only when the workload and infrastructure support it. A model ending with one healthy endpoint does not prove zero interruption for clients; measure the full maintenance sequence and retry behavior.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
prepare -> validate -> drain-or-migrate -> fence-old -> switch -> observe
rollback-before-cutover: retain old version
rollback-after-data-change: requires an explicit compatibility plan
```

## Try it

1. Press play at the defaults. With Old writer is stopped or fenced = Off, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 1.
2. Stop the old writer before preparing a replacement. With Old writer is stopped or fenced = On, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 0.
3. Prepare and promote a replacement with the old writer fenced. With Old writer is stopped or fenced = On, Replacement is ready = On, Request replacement promotion = On, the Writable endpoints reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Nova docs: Upgrades](https://docs.openstack.org/nova/latest/admin/upgrades.html)
