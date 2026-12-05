## Overview

Cluster API represents cluster infrastructure and machine lifecycle through Kubernetes custom resources and controllers. A management cluster reconciles those objects toward the requested state. Provider integrations translate that intent into infrastructure and bootstrap operations.

## How it works

- **Desired-state reconciliation:** A controller retry should reconcile the same resource identity and observed state. The example interrupts bootstrap for the third desired Machine, then compares a stable retry with an injected duplicate-identity bug. Creating an unrelated Machine for every retry is deliberately shown as faulty behavior, not described as normal Cluster API operation.
- **Worked example:** The cluster desires three workers and already has two Machines. An interrupted third bootstrap is retried. A stable worker-3 identity keeps the final object count at three; inventing a new Machine on each attempt leaves four. The duplicate path is an injected controller fault, not normal Cluster API behavior.
- **Operational decisions:** Inspect conditions, ownership, provider references and infrastructure state before forcing lifecycle changes. Protect credentials and management-cluster backups, and understand the selected provider and API versions. The sample names conceptual resources without prescribing an unverified YAML apiVersion or calling a real infrastructure provider.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
management objects: Cluster, control-plane provider, MachineDeployment
desired workers: 3
existing: worker-1, worker-2
interrupted bootstrap: worker-3
retry: reconcile worker-3, preserve its resource identity
```

## Try it

1. Press play at the defaults. With Reconcile a stable Machine identity = Off, the Extra Machine objects reading is 1.
2. Retry against the same Machine identity. With Reconcile a stable Machine identity = On, the Extra Machine objects reading is 0.
3. Inject unrelated identities for each retry again. With Reconcile a stable Machine identity = Off, the Extra Machine objects reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [The Cluster API Book: Concepts](https://cluster-api.sigs.k8s.io/user/concepts)
