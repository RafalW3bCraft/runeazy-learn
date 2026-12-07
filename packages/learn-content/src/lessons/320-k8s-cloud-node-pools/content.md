## Overview

A provider that runs Kubernetes for its customers has to move every node of every node pool to new versions, and the customers' Pods run on those nodes. Here one GKE Standard node pool of 6 nodes in one zone moves to a new GKE version with a surge upgrade. Each node runs 4 of a customer's web Pods and has no room for more. You choose maxSurge, maxUnavailable and how many extra VMs the project's quota still allows. The 6 nodes, the 4 Pods per node and the 10 minutes per round are this example's values.

## How it works

- **A surge node comes first:** with maxSurge, GKE provisions a new node, waits until it is ready, cordons and drains an old node, then deletes it. The defaults are maxSurge 1 and maxUnavailable 0: one node at a time, the pool never below its 6 nodes, and evicted Pods restart on the new node straight away. Six rounds of this example's 10 minutes take 60 minutes.
- **Quota caps the surge:** surge nodes are VMs like any other, so they count against the project's quota, the zone's available resources and reservations. With room for fewer extra nodes than maxSurge, fewer nodes are upgraded in parallel: in GKE's own table, maxSurge 5 with room for 2 upgrades 2 at a time. With no room at all and maxUnavailable 0, the upgrade fails, and GKE keeps retrying until it succeeds.
- **Fixed capacity recreates nodes in place:** maxUnavailable lets GKE cordon, drain and recreate an existing node without a new VM; on CPU node pools a version upgrade even reuses the same Compute Engine instance. GKE suggests maxSurge 0 and maxUnavailable 1 when there are no spare resources. The price is a pool one node short: if no other node has room, that node's 4 Pods wait in Pending until it is back.
- **Parallel nodes are surge plus unavailable:** GKE upgrades maxSurge + maxUnavailable nodes at a time, per zone, at most 100 in Standard mode and never more than the zone's nodes; a multi-zone pool goes one zone at a time. GKE's example: 30 nodes with maxSurge 2 and maxUnavailable 1 stay between 29 and 32 nodes, up to 3 disrupted at once. More at once finishes sooner but evicts more Pods together. The two settings cannot both be 0.
- **A drain waits one hour at most:** a drain evicts Pods through the Eviction API, which answers 429 Too Many Requests while a PodDisruptionBudget allows no more disruptions. In a surge upgrade GKE respects PDBs and the graceful termination period for up to one hour, then forcibly evicts the Pods that are left so the upgrade can go on. A strict PDB slows a GKE upgrade but does not stop it. This example's drains never wait.
- **Blue-green keeps the old pool:** a blue-green upgrade first creates a whole new green set of nodes, so the pool needs twice its resources. It cordons the old blue nodes, drains them in batches (1 node by default) and soaks for an hour by default; until the blue nodes are deleted, a rollback uncordons them. A surge upgrade that has finished cannot be rolled back, only downgraded. Without spare capacity blue-green is not possible. This example does not model it.

## Try it

1. Press play at the defaults: maxSurge 1, maxUnavailable 0, 1 spare VM in quota. **Nodes upgraded at once** reads 1 and **Upgrade time** 60 min.
2. Set **maxSurge** to 3. The quota still allows 1 extra VM. **Surge VMs created** reads 1 and **Nodes upgraded at once** stays 1.
3. Set **Spare VMs in quota** to 0. No surge VM can be created and no node may go down. **Nodes upgraded at once** reads 0.
4. Set **maxUnavailable** to 1. Nodes are recreated in place, one at a time. **Pods Pending, worst** reads 4 and the upgrade takes 60 min.

## Sources

- [Node upgrade strategies (Google Kubernetes Engine documentation)](https://cloud.google.com/kubernetes-engine/docs/concepts/node-pool-upgrade-strategies): surge upgrades, maxSurge (default 1) and maxUnavailable (default 0) per zone and the steps for each; Pods Pending when no node has room; reuse of the instance on CPU pools; maxSurge + maxUnavailable nodes at a time, at most 100 in Standard; the 30-node example; the four profiles; cancel and roll back; blue-green phases, batch node count, soak (3600 s by default), rollback and double resources
- [Ensure resources for node upgrades (Google Kubernetes Engine documentation)](https://cloud.google.com/kubernetes-engine/docs/how-to/node-upgrades-quota): surge nodes are subject to quota, resource availability and reservations; the table of maxSurge 5 with room for 5, 2 or 0 extra nodes, and the failing upgrade that GKE keeps retrying; blue-green needs twice the resources; fixed capacity for resource-constrained pools
- [About GKE cluster upgrades (Google Kubernetes Engine documentation)](https://cloud.google.com/kubernetes-engine/docs/concepts/cluster-upgrades): cordon and drain, PodDisruptionBudget and graceful termination respected for up to one hour in surge upgrades, Pending Pods, zone-by-zone upgrades
- [API-initiated Eviction (Kubernetes documentation)](https://kubernetes.io/docs/concepts/scheduling-eviction/api-eviction/): evictions respect PodDisruptionBudgets; 429 Too Many Requests when the budget does not allow one
- [kubectl drain (Kubernetes documentation)](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_drain/): cordon, eviction, --ignore-daemonsets, --timeout and --disable-eviction, which bypasses PodDisruptionBudgets
