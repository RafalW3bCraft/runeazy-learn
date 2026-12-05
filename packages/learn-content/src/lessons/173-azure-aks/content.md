## Overview

Azure Kubernetes Service runs the Kubernetes control plane for you; your Pods run on node pools of virtual machines. When a node pool moves to a new Kubernetes version or node image, AKS replaces its nodes with a rolling upgrade: it adds surge nodes, cordons and drains old nodes, and reimages them. Here an AKS Standard node pool of 6 nodes runs one Deployment, with a PodDisruptionBudget (PDB) of minAvailable 2. You choose max surge, whether the PDB is there, and the number of replicas. The 10 minutes per batch and the Pod placement are this example's.

## How it works

- **Surge nodes keep capacity:** before draining anything, AKS adds surge (buffer) nodes so evicted Pods have somewhere to go. Drained nodes are reimaged and become the buffer for the next set; the surge nodes are removed at the end. The default max surge is one extra node.
- **Max surge sets the batch size:** AKS cordons and drains as many old nodes at a time as there are surge nodes. Max surge is a whole number or a percentage of the pool, rounded up: 33% of 6 nodes is 1.98, so 2. Upgrading 6 nodes 1 at a time takes 6 batches; 2 at a time, 3.
- **Drains go through the PDB:** a drain evicts Pods through the Kubernetes Eviction API, which checks each Pod's PDB. With minAvailable 2 and 4 replicas, 2 disruptions are allowed; the rest wait until replacements are ready on other nodes.
- **Zero allowed disruptions blocks the drain:** with 2 replicas and minAvailable 2, ALLOWED DISRUPTIONS is 0. Every eviction is refused with Too Many Requests, the drain fails after the drain timeout (30 minutes by default), and the upgrade ends in UpgradeFailed with the node pool in a Failed state.
- **Faster means more at once:** a higher max surge finishes sooner but disrupts more at once and needs more quota: 100% drains every node together. Without a PDB that can take every replica down at once. Microsoft recommends 33% for production node pools.
- **Fix the budget and rerun:** to unblock it, let the PDB allow at least 1 disruption: add replicas, or lower minAvailable or use maxUnavailable. Then run az aks upgrade again to the same version, which reconciles the failed node pool.

## Try it

1. Press play at the defaults: max surge 1, PDB on, 4 replicas. **Upgrade time** reads 60 min and **Fewest replicas ready** 3.
2. Set **Max surge** to 33%. **Surge nodes** reads 2 and **Upgrade time** 30 min.
3. Set **Max surge** to 100% and switch off **PDB minAvailable 2**. **Upgrade time** reads 10 min and **Fewest replicas ready** 0.
4. Set **Max surge** back to 1, switch the PDB on and set **Replicas** to 2. **Upgrade status** reads UpgradeFailed and **Nodes upgraded** 0 of 6.

## Sources

- [Configure rolling upgrades for Azure Kubernetes Service (AKS) node pools (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/aks/upgrade-aks-node-pools-rolling): AKS adds surge nodes, cordons and drains as many nodes at a time as there are surge nodes, reimages them and removes the surge nodes; max surge defaults to 1, takes an integer or a percentage rounded up, 100% drains all nodes at once, 33% is recommended for production; surge needs quota; drain timeout 30 minutes by default (5 minutes to 24 hours), after which the upgrade stops
- [Troubleshoot UpgradeFailed errors due to eviction failures caused by PDBs in Azure Kubernetes Service (Microsoft Learn)](https://learn.microsoft.com/en-us/troubleshoot/azure/azure-kubernetes/create-upgrade-delete/error-code-poddrainfailure): with ALLOWED DISRUPTIONS 0 evictions are refused with Too Many Requests, the upgrade fails with UpgradeFailed and the cluster or node pool falls into a Failed state; adjust the PDB or add replicas, then upgrade again to the same version
- [Best practices for basic scheduler features in Azure Kubernetes Service (AKS) (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/aks/operator-best-practices-scheduler): the Eviction API evaluates the PDB during an AKS node drain; minAvailable or maxUnavailable, not both; an ALLOWED DISRUPTIONS value of 0 can block a drain
- [How Azure Kubernetes Service (AKS) cluster upgrades work (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/aks/upgrade-conceptual): a step-by-step surge upgrade, and how a restrictive PDB can leave a node on the old version when the Cordon undrainable node behavior is set
- [Upgrade options and recommendations for Azure Kubernetes Service (AKS) clusters (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/aks/upgrade-cluster): max surge, PDB, drain timeout and soak time together; surge as a multiple of three keeps zones balanced; capacity errors when max surge is too high
