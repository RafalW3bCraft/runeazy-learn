## Overview

A node pool groups worker machines with a common configuration and lifecycle policy. Desired count, permitted size, infrastructure capacity and node readiness are different values. A managed API accepting a scale request does not mean the requested nodes already exist and are ready.

## How it works

- **Desired and available capacity:** Controllers reconcile desired pool state through machine creation, bootstrap and node registration. The bounded example computes final available workers from desired size, a maximum of five and explicit machine capacity. It does not time a real cloud boot or imply every allocated machine becomes a healthy Kubernetes Node immediately.
- **Worked example:** The pool desires four nodes but has three available machines and a maximum of five, leaving one request unfilled. Five available machines can satisfy four requests. Six desired nodes still exceed the five-node maximum. Readiness and quota are explicit final-state assumptions rather than real-time provisioning measurements.
- **Operational decisions:** Keep minimum, maximum, workload requirements and autoscaler policy aligned. Drain safely during scale-down and consider disruption budgets and local state. Observe quota errors, bootstrap failures and unavailable zones when a pool stays below target rather than repeatedly increasing the desired count without investigating the limiting resource.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
desired worker replicas: 4
pool maximum: 5
available machines: 3
ready workers in this final-state example: 3
unfilled request count: 1
```

## Try it

1. Press play at the defaults. With Desired worker nodes = 4, Available machines = 3, the Unfilled node requests reading is 1.
2. Provide five machines for four desired workers. With Desired worker nodes = 4, Available machines = 5, the Unfilled node requests reading is 0.
3. Request six workers with a pool maximum of five. With Desired worker nodes = 6, Available machines = 5, the Unfilled node requests reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [The Cluster API Book: Concepts](https://cluster-api.sigs.k8s.io/user/concepts)
