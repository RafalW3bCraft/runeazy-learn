## Overview

Hosted control planes run customer control-plane components as workloads in a management environment. This can improve resource utilization and centralize operation, while creating dependencies on the management cluster. Tenant control planes and tenant worker nodes remain separate parts of the design.

## How it works

- **Management failure domains:** Placing control-plane pods on management hosts changes which failures remove their replicas. The example counts pods lost from one host, not unavailable tenant clusters. A tenant can remain available if its other replicas, API routing and storage satisfy the intended high-availability requirements.
- **Worked example:** The shared management host carries two tenant control-plane pods, so its loss removes two replicas. A dedicated illustrated host contains one such pod and loses one. The metric counts lost pods rather than unavailable tenant clusters: other control-plane replicas can preserve service when placed correctly.
- **Operational decisions:** Spread replicas across suitable management failure domains and protect tenant-specific state and credentials. Plan management-cluster upgrades, capacity, recovery and API reachability independently of the worker fleet. A namespace boundary alone should not be presented as complete isolation for untrusted control-plane workloads.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
management cluster:
  tenant A control-plane pods
  tenant B control-plane pods
tenant worker pools: separate workload environments
loss counter: control-plane pod replicas, not customer outage count
```

## Try it

1. Press play at the defaults. With Two tenant control-plane pods share this host = On, The illustrated management host fails = On, the Control-plane pods lost reading is 2.
2. Use a dedicated host with one control-plane pod. With Two tenant control-plane pods share this host = Off, The illustrated management host fails = On, the Control-plane pods lost reading is 1.
3. Keep the shared host healthy. With Two tenant control-plane pods share this host = On, The illustrated management host fails = Off, the Control-plane pods lost reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [HyperShift docs: architecture diagrams](https://hypershift.pages.dev/reference/architecture/)
