## Overview

Google Kubernetes Engine (GKE) runs the Kubernetes control plane for you and offers two modes for the nodes. In Standard mode you create node pools of Compute Engine VMs and pay for those VMs. In Autopilot mode Google creates and scales the nodes and you pay for what your Pods request. Here one Deployment runs either on a Standard pool of 3 e2-standard-4 nodes or in Autopilot. You choose the mode, the Pod's resource requests and the number of replicas. The pool, the Pod sizes and the prices, Iowa (us-central1) list prices read in December 2026, are this example's. Boot disks, system Pods, ephemeral storage and the cluster management fee, which is the same in both modes, are left out.

## How it works

- **Standard bills whole nodes:** you are billed for each node's Compute Engine instance until the node is deleted, whether Pods use it or not. 3 e2-standard-4 nodes are 12 vCPUs and 48 GiB for $0.402 an hour. 20 Pods of 250m request 5 vCPUs, so 58% of the vCPUs billed are not requested.
- **Autopilot bills Pod requests:** general-purpose Autopilot Pods are charged per second for the CPU, memory and ephemeral storage that running Pods request. The node size or quantity does not matter, and system Pods, operating system overhead and unallocated space are not charged. The same 20 Pods cost 5 x $0.0445 + 10 x $0.0049225 = $0.272 an hour.
- **Small requests are raised:** Autopilot enforces minimum requests: 50m of CPU and 52 MiB of memory on clusters that support bursting, 250m and 512 MiB on those that do not. A Pod asking for 20m and 32 MiB is billed as 50m and 52 MiB. The CPU to memory ratio must also stay between 1:1 and 1:6.5, vCPU to GiB; Autopilot raises the smaller side, so 4 vCPU with 1 GiB becomes 4 GiB.
- **Missing requests get defaults:** a container with no requests gets 0.5 vCPU and 2 GiB in Autopilot, and is billed for them: 20 such Pods cost $0.642 an hour. In Standard a Pod with no requests reserves nothing on its node.
- **A full node pool leaves Pods Pending:** GKE reserves part of every Standard node, 80m of CPU on 4 vCPUs, leaving 3,920m allocatable: 15 Pods of 250m. The pool holds 45, so at 50 replicas 5 stay Pending until you add nodes or turn on the cluster autoscaler. Autopilot provisions nodes for new Pods by itself.
- **A higher price for each vCPU:** Autopilot's price for each vCPU and GiB is higher than the same capacity bought as nodes: 12 vCPUs and 48 GiB requested in Autopilot would cost $0.770 an hour against $0.402. So Autopilot costs less while the pool would sit part empty, here below 30 replicas, and a well filled pool costs less above that.

## Try it

1. Press play at the defaults: Standard, Pods of 250m and 512 MiB, 20 replicas. **vCPU billed** reads 12, **vCPU requested** 5 and **Cost per hour** $0.402.
2. Switch on **Autopilot**. **vCPU billed** reads 5 and **Cost per hour** $0.272.
3. Set **Pod requests** to 20m, 32 MiB. **Billed per Pod** reads 50m, 52 MiB and **Billed but not requested** 60%.
4. Set **Pod requests** back to 250m, 512 MiB, switch **Autopilot** off and set **Replicas** to 50. **Pods pending** reads 5, and **Other mode would cost** reads $0.679.

## Sources

- [Google Kubernetes Engine pricing (Google Cloud)](https://cloud.google.com/kubernetes-engine/pricing): Standard node pools are billed as Compute Engine instances until the nodes are deleted; general-purpose Autopilot Pods are charged per second for the CPU, memory and ephemeral storage they request; system DaemonSet Pods, operating system overhead, unallocated space and unscheduled Pods are not charged; Autopilot $0.0445 per vCPU hour and $0.0049225 per GiB hour in Iowa
- [Resource requests in Autopilot (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/autopilot-resource-requests): defaults of 0.5 vCPU and 2 GiB; minimums of 50m CPU and 52 MiB with bursting, 250m and 512 MiB without; CPU to memory ratio between 1:1 and 1:6.5 for general-purpose Pods; 4 vCPU with 1 GiB is raised to 4 GiB
- [General Purpose VM pricing (Google Cloud)](https://cloud.google.com/products/compute/pricing/general-purpose): e2-standard-4, 4 vCPUs and 16 GiB, $0.13402284 an hour in Iowa
- [About GKE node sizing (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/plan-node-sizes): GKE reserves 6% of the first core, 1% of the next, 0.5% of the next two; the example node with 4 CPUs shows 3920m allocatable; memory reservations
- [Compare features in Autopilot and Standard clusters (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/resources/autopilot-standard-feature-comparison): in Standard you create and manage nodes and pay for node capacity whether Pods use it or not; Autopilot scales the quantity and size of nodes from the Pods in the cluster
- [GKE Autopilot overview (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/autopilot-overview): Google manages nodes and scaling, provisions new nodes for added Pods and sets default requests for workloads without them
- [About node pools (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/node-pools): the default node pool has three nodes in each of the cluster's zones
- [About GKE cluster autoscaling (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/cluster-autoscaler): the cluster autoscaler adds nodes when unschedulable Pods need capacity and removes underused nodes
- [Configure Pod bursting in GKE (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/how-to/pod-bursting-gke): Autopilot clusters support bursting from version 1.30.2-gke.1394000 with cgroupv2
- [Configure maximum Pods per node (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/how-to/flexible-pod-cidr): Standard clusters allow up to 110 Pods a node by default
- [Resource Management for Pods and Containers (Kubernetes docs)](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): the scheduler keeps the sum of the requests of a node's Pods within the node's capacity
- [Pod Quality of Service Classes (Kubernetes docs)](https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/): a Pod with no requests or limits is BestEffort and is evicted first under node pressure
