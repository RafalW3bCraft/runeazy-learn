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

- [Kubernetes: Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- [Kubernetes: Resource management for pods and containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Kubernetes: Kubernetes scheduler](https://kubernetes.io/docs/concepts/scheduling-eviction/kube-scheduler/)
- [Kubernetes: Taints and tolerations, taint-based evictions](https://kubernetes.io/docs/concepts/scheduling-eviction/taint-and-toleration/#taint-based-evictions)
- [Kubernetes: Pods, working with pods](https://kubernetes.io/docs/concepts/workloads/pods/#working-with-pods)
