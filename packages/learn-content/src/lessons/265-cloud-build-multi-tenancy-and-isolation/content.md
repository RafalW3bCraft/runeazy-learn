## Overview

A multi-tenant cloud runs customers who do not trust each other on the same machines. Isolation has two halves: security, so one tenant cannot read or attack another, and performance, so one tenant cannot starve another. AWS Lambda and Fargate get the first from Firecracker microVMs on KVM, each with its own guest kernel; the second comes from Linux cgroups on the host. Here tenant A's single-threaded Node.js API, needing 5 ms of CPU per request, shares a 4-core host with tenant B's batch threads. You choose the CPU isolation, B's busy threads and A's load. A's latency is a queueing estimate (M/M/1), not a measurement.

## How it works

- **Noisy neighbours:** with both microVMs' threads in one cgroup, Linux shares cores per thread. Nine runnable threads on 4 cores leave A 0.44 of a core for a load needing 0.75: 61 requests a second time out.
- **cpu.weight:** one cgroup per VM with equal weights entitles each to half the host. A gets the core it needs (20 ms), and B uses the rest, 3.25 cores, because weights are work-conserving.
- **cpu.max:** a hard cap of 2 cores on B protects A too, but B is throttled while 1.25 cores sit idle.
- **cpuset pinning:** dedicated cores (A on core 0, B on cores 1 to 3) remove sharing entirely; A's unused quarter-core cannot be borrowed.
- **MicroVMs as the security boundary:** containers share the host kernel; a microVM adds a guest kernel and hardware virtualisation, and Firecracker's jailer adds namespaces, chroot, cgroups and seccomp around each VMM process.

## Try it

1. Press play at the defaults: no CPU isolation, tenant B with 8 busy threads, tenant A at 150 req/s. Many of A's replies come back as 504. **CPU for A** reads 0.44 and **Timeouts/s** 61.
2. Set **Tenant B busy threads** to 2. A answers every request again. **Latency** reads 20 ms and **Timeouts/s** 0.
3. Set **Tenant B busy threads** to 8 and **CPU isolation** to cpu.weight per VM. A is healthy despite the busy neighbour. **Latency** reads 20 ms and **Cores for B** 3.25.
4. Set **CPU isolation** to cpu.max on B. B's replies show throttled and its share drops. **Cores for B** reads 2 and **Idle cores** 1.25.
5. Set **CPU isolation** to cpuset pinning. A keeps core 0 to itself and B gets cores 1 to 3. **Cores for B** reads 3 and **Idle cores** 0.25.

## Sources

- [Agache et al., Firecracker: Lightweight Virtualization for Serverless Applications (NSDI 2020)](https://www.usenix.org/conference/nsdi20/presentation/agache)
- [Firecracker: design](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md)
- [Firecracker: jailer](https://github.com/firecracker-microvm/firecracker/blob/main/docs/jailer.md)
- [Linux kernel: Control Group v2 (cpu.weight, cpu.max, cpuset)](https://docs.kernel.org/admin-guide/cgroup-v2.html)
