## Overview

A cluster scheduler decides which machine runs each piece of work. In Kubernetes that is kube-scheduler: it takes each pod that has no node yet, filters out the nodes that cannot hold it, scores the rest and binds the pod to the best one. Here a Deployment of `web` pods with CPU and memory requests is scheduled onto three worker nodes of 4 CPU and 8 GiB allocatable, two of which already run other pods. You choose the number of replicas, the requests and the scoring strategy. Node sizes and existing requests are this example's values, and only the NodeResourcesFit plugin scores here; a real default profile also weighs balance, affinity, taints and topology spread.

## How it works

- **Requests, not usage:** the scheduler adds up the requests of the pods on a node, not what they really use. A node is full when requests reach allocatable (capacity minus reserved resources), however idle it is.
- **Filter then score:** for each pod, NodeResourcesFit drops nodes where requests plus the pod's would exceed allocatable, then scores the survivors 0 to 100. Six 1000m, 2 GiB pods spread 2, 3 and 1 over node-a, node-b and node-c.
- **LeastAllocated or MostAllocated:** LeastAllocated, the default, prefers the emptiest node and spreads pods; MostAllocated prefers the fullest and packs them, leaving node-b with 3000m free instead of 1000m on every node.
- **Fragmentation:** a pod must fit on one node. Six 2500m pods leave 4000m free in total but at most 2000m on any node, so 4 stay Pending.
- **Pending and FailedScheduling:** a pod no node can hold stays Pending with an event such as `0/3 nodes are available: 3 Insufficient memory.` It is retried when the cluster changes; Cluster Autoscaler or preemption can make room.

## Try it

1. Press play at the defaults: 6 replicas of 1000m and 2 GiB, LeastAllocated. Pods go to node-b first, then alternate with node-a, and the last lands on node-c. **Pending** reads 0 and **Largest free** 1000m.
2. Set **Scoring strategy** to MostAllocated. Pods fill node-c, then node-a, and only the last goes to node-b. **Largest free** reads 3000m.
3. Set **Scoring strategy** to LeastAllocated and **CPU request** to 2500. Two pods start, then the scheduler logs FailedScheduling for every other one. **Pending** reads 4 although **Free CPU** reads 4000m.
4. Set **CPU request** to 1000 and **Memory request** to 4. Four pods start; the rest fail with 3 Insufficient memory. **Pending** reads 2 with **Free CPU** at 5000m.
5. Set **Memory request** to 2 and **Replicas** to 12. Nine pods fill every node to 4000m and three stay Pending with 3 Insufficient cpu. **Pending** reads 3.

## Sources

- [Kubernetes: Kubernetes Scheduler](https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/)
- [Kubernetes: Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Kubernetes: Resource Bin Packing](https://kubernetes.io/docs/concepts/scheduling-eviction/resource-bin-packing/)
- [Kubernetes: Scheduling Framework](https://kubernetes.io/docs/concepts/scheduling-eviction/scheduling-framework/)
- [Kubernetes: Reserve Compute Resources for System Daemons](https://kubernetes.io/docs/tasks/administer-cluster/reserve-compute-resources/)
- [Verma et al., Large-scale cluster management at Google with Borg (EuroSys 2015)](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/)
- [Scheduler Configuration](https://kubernetes.io/docs/reference/scheduling/config/): NodeResourcesFit scoring strategies, LeastAllocated as default, default score plugins
- [Scheduler Performance Tuning](https://kubernetes.io/docs/concepts/scheduling-eviction/scheduler-perf-tuning/): percentageOfNodesToScore stops the search once enough feasible nodes are found
- [Pod Priority and Preemption](https://kubernetes.io/docs/concepts/scheduling-eviction/pod-priority-preemption/): the scheduling queue orders pending pods by priority; preemption evicts lower-priority pods
- [kube-scheduler source: framework interface.go and default_plugins.go](https://github.com/kubernetes/kubernetes/tree/master/pkg/scheduler): score plugins return 0 to 100; default plugin weights; `0/%v nodes are available` and `Insufficient cpu`/`Insufficient memory` messages
- [Borg: The Predecessor to Kubernetes (2015-04-23)](https://kubernetes.io/blog/2015/04/borg-predecessor-to-kubernetes/): Kubernetes traces its lineage directly from Borg
