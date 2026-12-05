## Overview

A managed cache upgrade needs an engine-compatible replacement, synchronized data and a controlled client cutover. Replacing replicas first can reduce risk, but version compatibility and client behavior determine the actual interruption. A successful final state is not evidence of zero downtime.

## How it works

- **Mechanism:** Prepare and validate the replacement, confirm the chosen replication and persistence path, and transfer write authority through a guarded cutover. The experiment permits replacement promotion only after the old writer is fenced and the candidate is ready. Stopping the old writer too early exposes a serving gap.
- **Worked example:** The old writer starts available. Stopping it before a candidate is ready creates an interruption. The guarded replacement promotes only when the candidate is ready and the old writer is fenced, restoring one writable endpoint.
- **Operational decisions:** Test supported upgrade paths, modules, commands and client reconnect behavior before changing the fleet. Keep rollback and data-divergence procedures explicit. Monitor replication progress, latency and failover effects between batches, and define the point where returning to the old version would require restoring data.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
replica-first upgrade: prepare -> validate -> catch-up
cutover: fence old -> promote ready replacement -> reroute clients
observe: errors, latency, replication position
rollback: explicit compatibility and data policy
```

## Try it

1. Press play at the defaults. With Old writer is stopped or fenced = Off, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 1.
2. Stop the old writer before preparing a replacement. With Old writer is stopped or fenced = On, Replacement is ready = Off, Request replacement promotion = Off, the Writable endpoints reading is 0.
3. Prepare and promote a replacement with the old writer fenced. With Old writer is stopped or fenced = On, Replacement is ready = On, Request replacement promotion = On, the Writable endpoints reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Replication](https://valkey.io/topics/replication/)
