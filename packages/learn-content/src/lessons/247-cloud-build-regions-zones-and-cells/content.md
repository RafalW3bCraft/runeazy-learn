## Overview

Cloud infrastructure is divided into boundaries intended to limit correlated failures. Regions, availability zones and cells answer different questions about geography, independent infrastructure and service blast radius. A label is useful only when dependencies actually respect the intended boundary.

## How it works

- **Mechanism:** A region contains zones, while a service can divide its workload into bounded cells within its chosen deployment topology. Cells are a service architecture pattern rather than a universal subdivision enforced by every cloud. This example nests two cells per zone solely to make three fault scopes easy to compare.
- **Worked example:** The region contains three zones, each with two cells of two VMs. A single-cell fault affects two VMs, a zone fault four, and a regional fault all twelve. This example assumes dependencies obey those boundaries.
- **Operational decisions:** Map power, network, control-plane, identity and storage dependencies before claiming independence. Keep cell routing and shared dependencies from turning one local failure into a fleet outage. A multi-zone design can survive an illustrated zone loss while remaining vulnerable to a regional or shared-service failure.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
region-1
  zone-a: cell-a1 [vm1, vm2], cell-a2 [vm3, vm4]
  zone-b: cell-b1 [vm5, vm6], cell-b2 [vm7, vm8]
  zone-c: cell-c1 [vm9, vm10], cell-c2 [vm11, vm12]
```

## Try it

1. Press play at the defaults. With Failed boundary = One cell, the Affected instances reading is 2.
2. Lose one full zone. With Failed boundary = One zone, the Affected instances reading is 4.
3. Lose the whole region. With Failed boundary = Whole region, the Affected instances reading is 12.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [What is a cell-based architecture? (AWS docs)](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/what-is-a-cell-based-architecture.html)
