## Overview

A managed Kubernetes service can operate a separate control plane for each customer cluster. It must provide the API, consistent storage, controllers and lifecycle operations while defining what remains the customer responsibility. A running API process is only one part of control-plane health.

## How it works

- **API and storage authority:** The example requires an available API server and a majority of three etcd members for control-plane writes. Existing worker Pods remain represented when that write path fails. This distinction explains why applications can continue running while scheduling, updates or reconciliation are impaired.
- **Worked example:** The example control plane has three etcd members and needs two to accept writes, plus an available API server. Existing six worker Pods remain in the diagram when control-plane writes fail. Their continued execution does not mean scheduling, updates or reconciliation still work.
- **Operational decisions:** Design API endpoints, certificate rotation, etcd recovery and control-plane placement together. Separate tenant credentials and storage, monitor each cluster and rehearse failure modes. The stage is a managed-service teaching design, not an actual provisioner or a claim that Kubernetes guarantees uninterrupted workloads during every control-plane failure.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
customer cluster A:
  API endpoint -> API servers -> etcd quorum
  scheduler and controllers reconcile desired state
  worker nodes run existing Pods
example etcd: 3 members, write quorum 2
```

## Try it

1. Press play at the defaults. With Unavailable etcd members = 1, API server is available = On, the Writable control planes reading is 1.
2. Lose two of the three etcd members. With Unavailable etcd members = 2, API server is available = On, the Writable control planes reading is 0.
3. Keep an etcd majority but lose the API endpoint. With Unavailable etcd members = 1, API server is available = Off, the Writable control planes reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Kubernetes docs: Options for Highly Available Topology](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/ha-topology/)
