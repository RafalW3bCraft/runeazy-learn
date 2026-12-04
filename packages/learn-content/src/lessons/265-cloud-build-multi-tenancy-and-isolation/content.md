## Overview

A multi-tenant cloud runs customers who do not trust each other on the same machines. Isolation has two halves: security, so one tenant cannot read or attack another, and performance, so one tenant cannot starve another. AWS Lambda (and Fargate, per AWS's 2020 paper) gets the first from Firecracker microVMs on KVM, each with its own guest kernel; the second comes from Linux cgroups on the host. Here tenant A's single-threaded Node.js API, needing 5 ms of CPU per request, shares a 4-core host with tenant B's batch threads. You choose the CPU isolation, B's busy threads and A's load. A's latency is a queueing estimate (M/M/1), not a measurement.

## How it works

- **Noisy neighbours:** with both microVMs' threads in one cgroup, Linux shares cores per thread. Nine runnable threads on 4 cores leave A 0.44 of a core for a load needing 0.75: 61 requests a second time out.
- **cpu.weight:** one cgroup per VM with equal weights entitles each to half the host. A gets the core it needs (20 ms), and B uses the rest, 3.25 cores, because weights are work-conserving.
- **cpu.max:** a hard cap of 2 cores on B protects A too, but B is throttled while 1.25 cores sit idle.
- **cpuset pinning:** dedicated cores (A on core 0, B on cores 1 to 3) remove sharing entirely; A's unused quarter-core cannot be borrowed.
- **MicroVMs as the security boundary:** containers share the host kernel; a microVM adds a guest kernel and hardware virtualisation; Firecracker's jailer adds namespaces, a chroot and cgroups around each VMM process, and Firecracker installs seccomp filters.

## Try it

1. Press play at the defaults: no CPU isolation, tenant B with 8 busy threads, tenant A at 150 req/s. Many of A's replies come back as 504. **CPU for A** reads 0.44 and **Timeouts/s** 61.
2. Set **Tenant B busy threads** to 2. A answers every request again. **Latency** reads 20 ms and **Timeouts/s** 0.
3. Set **Tenant B busy threads** to 8 and **CPU isolation** to cpu.weight per VM. A is healthy despite the busy neighbour. **Latency** reads 20 ms and **Cores for B** 3.25.
4. Set **CPU isolation** to cpu.max on B. B's replies show throttled and its share drops. **Cores for B** reads 2 and **Idle cores** 1.25.
5. Set **CPU isolation** to cpuset pinning. A keeps core 0 to itself and B gets cores 1 to 3. **Cores for B** reads 3 and **Idle cores** 0.25.

## Sources

- [Firecracker: Lightweight Virtualization for Serverless Applications, Agache et al. (NSDI 2020)](https://www.usenix.org/conference/nsdi20/presentation/agache): a Rust VMM on KVM deployed in Lambda and Fargate; under 5 MB memory overhead and under 125 ms boot; hundreds or thousands of microVMs per worker; network, block, serial and partial i8042 devices; the jailer's chroot, namespaces and seccomp-bpf sandbox; pre-booted pools because 125 ms is not fast enough for Lambda's scale-up path
- [Firecracker Design (firecracker-microvm/firecracker, docs/design.md)](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md): VirtIO net, block and vsock, serial console and partial keyboard controller; seccomp filters installed by Firecracker itself; the jailer sets up cgroups and chroot and drops privileges; per-microVM cgroups for cpuset affinity and CPU quota; oversubscription of host CPU and memory
- [Jailer (firecracker-microvm/firecracker, docs/jailer.md)](https://github.com/firecracker-microvm/firecracker/blob/main/docs/jailer.md): cgroup per microVM under the parent cgroup (default the exec file name), mount namespace and chroot, optional network and PID namespaces, dropped uid/gid
- [Firecracker (project home page)](https://firecracker-microvm.github.io/): powers AWS Lambda; under 125 ms boot, under 5 MiB per VM, five emulated devices
- [Control Group v2 (Linux kernel documentation)](https://docs.kernel.org/admin-guide/cgroup-v2.html): weights are work-conserving, default 100; cpu.max "$MAX $PERIOD" in microseconds, default "max 100000"; cpu.stat usage_usec, nr_periods, nr_throttled, throttled_usec; cpuset.cpus
- [Resource Management for Pods and Containers (Kubernetes docs)](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): the kubelet passes requests and limits to the container runtime, which configures cgroups; a CPU request is a weighting and a limit a hard ceiling
- [Control CPU Management Policies on the Node (Kubernetes docs)](https://kubernetes.io/docs/tasks/administer-cluster/cpu-management-policies/): the static policy gives exclusive CPUs to Guaranteed pods with integer CPU requests
- [Hypervisors (Kata Containers docs)](https://github.com/kata-containers/kata-containers/blob/main/docs/hypervisors.md): Kata Containers supports Firecracker as a hypervisor
- [Don't Block the Event Loop (or the Worker Pool) (Node.js docs)](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop): Node.js runs JavaScript on one Event Loop thread, with a Worker Pool for expensive tasks
