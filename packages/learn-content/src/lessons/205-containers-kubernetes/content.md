## Overview

A container packages an application with everything it needs and runs it as an isolated process on a shared Linux kernel. Kubernetes runs containers across a fleet of machines: you declare what should run, and controllers keep making it so, placing pods where their resource requests fit and replacing them when machines fail. Here a Deployment of web pods, each requesting 2 CPUs, runs on three nodes with 4 CPUs allocatable each, and nodes are taken away.

## How it works

- **An image runs as an isolated process:** an image is a stack of read-only filesystem layers and a command. On a node, the kubelet asks containerd to pull it and start the process in its own PID, network and mount namespaces, with cgroups enforcing limits: go over a 512Mi memory limit and the kernel kills it, shown as OOMKilled with exit code 137. Containers share the node’s kernel, which is why they start fast and why they are not virtual machines.
- **Requests decide where pods fit:** the scheduler places a pod only on a node whose allocatable CPU and memory, minus what other pods have requested, covers the pod’s requests, and among those prefers the least allocated. Actual usage does not matter. At 2 CPUs per pod two fit on a 4-CPU node, so 4 replicas spread as 2, 1 and 1; 8 replicas leave 2 Pending with Insufficient cpu even with every node up.
- **Controllers keep desired state:** `kubectl apply` only records `replicas: 4`. The ReplicaSet controller compares that with the pods that exist and creates or deletes pods to match. When node1 fails, its pods are evicted after a toleration of 5 minutes by default, the controller creates replacements, and the scheduler puts them on node2 and node3: 4 ready again. Pods created on their own, with no controller, are not replaced: 2 ready.
- **Spare capacity is part of the design:** recovery needs room. With one node down the survivors can hold all four pods; with two down, one 4-CPU node holds two and 2 stay Pending. Plan for losing a node (or a zone), spread replicas with topology spread constraints, use a PodDisruptionBudget for planned maintenance, and let a cluster autoscaler add nodes when pods are Pending.

## Try it

1. Press play at the defaults: 4 replicas requesting 2 CPUs, all three nodes up, managed by a Deployment. The scheduler binds the pods two, one and one across the nodes and every kubelet reports Ready. **Ready pods** reads 4.
2. Set **Nodes down** to 1. node1 goes NotReady, its two pods are lost, and two replacements are bound to node2 and node3. **Ready pods** reads 4.
3. Set **Nodes down** to 2. Replacements are created, but node3 can hold only two 2-CPU pods; the rest stay Pending. **Ready pods** reads 2 and **Pending pods** 2.
4. Set **Nodes down** to 1 and turn off **Managed by a Deployment**. The pods on node1 are lost and nothing recreates them, though node2 and node3 have room. **Ready pods** reads 2.

## Sources

- [Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/): a Deployment describes desired state and its controller moves actual state toward it; its ReplicaSet creates the pods set by `.spec.replicas`
- [ReplicaSet](https://kubernetes.io/docs/concepts/workloads/controllers/replicaset/): a ReplicaSet maintains a stable set of replica pods, creating and deleting pods to reach the desired number
- [Kubernetes Scheduler](https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/): filtering by resource requests, scoring, binding to the highest score, random choice among equal scores, unschedulable pods stay unscheduled
- [Scheduler Configuration](https://kubernetes.io/docs/reference/scheduling/config/): NodeResourcesFit scores with LeastAllocated by default
- [Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): the scheduler sums requests even when real usage is low; CPU request as a cgroup weighting; memory limit enforced by the kernel OOM killer; OOMKilled with exit code 137; FailedScheduling with insufficient cpu
- [Pod Quality of Service Classes](https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/): memory.max is the cgroup v2 hard limit
- [Taints and Tolerations](https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions): not-ready and unreachable taints; automatic tolerations with tolerationSeconds=300 keep pods bound for 5 minutes
- [Node Status](https://kubernetes.io/docs/reference/node/node-status/): the kubelet renews its Lease every 10 seconds by default
- [Pods](https://kubernetes.io/docs/concepts/workloads/pods/#working-with-pods): pods are relatively ephemeral, disposable entities; when a node fails, a controller creates a replacement pod and the scheduler places it
- [Pod Lifecycle](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/): a pod is never rescheduled to a different node; pods on a dead node are marked for deletion after a timeout
- [kubectl run](https://kubernetes.io/docs/reference/kubectl/generated/kubectl_run/): creates and runs an image in a pod
- [Node Autoscaling](https://kubernetes.io/docs/concepts/cluster-administration/node-autoscaling/): autoscalers provision nodes, most commonly virtual machines, for pods that cannot be scheduled
