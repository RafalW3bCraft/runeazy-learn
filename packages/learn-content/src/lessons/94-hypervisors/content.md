## Overview

A hypervisor turns one physical server into several virtual machines. Each guest sees its own vCPUs and memory and runs its own operating system; the hypervisor schedules those vCPUs onto the host's hardware threads and maps guest memory onto real memory. It can **pin** resources, giving every vCPU its own thread and every GiB its own memory, or **overcommit**, promising more than the host has. This lesson puts EC2-sized VMs, 16 vCPUs and 32 GiB each, on a host of 96 threads and 192 GiB, and asks what each choice costs.

## How it works

- **Virtual machines:** a hypervisor runs guest operating systems side by side with strong isolation. Xen (2003) ran many guests at a few percent overhead; KVM turns Linux into a hypervisor, and AWS's Nitro Hypervisor is built on it.
- **Pinned resources:** EC2's fixed-performance instances get dedicated cores and memory for their lifetime. A c5.4xlarge is 16 vCPUs and 32 GiB; a c5.metal is 96 vCPUs and 192 GiB, so six fill a host and a seventh is turned away.
- **CPU overcommit:** promising more vCPUs than threads. Twelve such VMs are 192 vCPUs on 96 threads, 2 per thread, and nobody notices while each is 20% busy. Google lets sole-tenant VMs overcommit CPU for workloads with low use and uncorrelated bursts.
- **Steal time:** when more vCPUs want to run than there are threads, some wait. KVM tells each guest how long its vCPU was ready but did not run: its steal time. If 12 VMs are all 100% busy, each vCPU waits half the time.
- **Memory overcommit:** promising more memory than exists. Memory guests have never touched costs nothing, but every page they use needs real memory; if they touch more than the host has, the hypervisor must reclaim or swap pages. Firecracker runs overcommitted microVMs in production at ratios up to 10x.
- **Offloading the hypervisor:** classic hypervisors run devices and management in a privileged VM, Xen's dom0. Nitro moved those jobs onto separate Nitro Cards and left a minimal hypervisor with no shell and no networking stack, so nearly all of the host goes to guests.

## Try it

1. Press play at the defaults: pinned resources, 6 VMs, 20% CPU busy, 50% memory used. **VMs running** reads 6, **vCPUs per thread** 1, **Steal time** 0% and **Memory touched** 96 GiB.
2. Set **VMs asked for** to 12. **VMs running** stays 6 and **Turned away** reads 6: pinned, the host is full.
3. Set **Resources** to Overcommitted. **VMs running** reads 12, **vCPUs per thread** 2, **Runnable vCPUs** 38.4 and **Steal time** 0%.
4. Set **Guest CPU busy** to 100%. **Runnable vCPUs** reads 192 and **Steal time** 50%: every guest gets half the CPU it wants.
5. Set **VMs asked for** to 24. **Steal time** reads 75%, and **Memory touched** is 384 GiB, so **Memory short** reads 192 GiB.
6. Set **Guest CPU busy** to 20%. **Steal time** returns to 0%, but **Memory short** stays 192 GiB: idle CPU is easy to share, used memory is not.

## Model limits

Busy guests share the threads fairly and steal time is the shortfall averaged over time; real schedulers, bursts and cache effects make it uneven. The hypervisor's own use of the host is ignored, as is how memory is reclaimed (ballooning, compression, swapping) and what that costs. Host and VM sizes are EC2's c5.metal and c5.4xlarge; the overcommit ratios are illustrations, not any provider's settings.

## Sources

- [AWS Whitepaper: The Security Design of the AWS Nitro System](https://docs.aws.amazon.com/whitepapers/latest/security-design-of-aws-nitro-system/security-design-of-aws-nitro-system.html): Traditional virtualization primer (device models; dom0, Hyper-V root partition); The Nitro System journey (dom0 eliminated from C5 in 2017; minimized KVM-based hypervisor; functions offloaded to Nitro Cards); The Nitro Hypervisor (no networking stack, no general-purpose file system, no shell; nearly all virtualization functionality on Nitro cards); side-channel protections (fixed-performance instances pinned, c5.4xlarge 16 vCPUs and 32 GiB; burstable instances overcommit CPU and memory; memory pages swapped; cores never shared simultaneously)
- [Amazon EC2 instance type specifications: compute optimized](https://docs.aws.amazon.com/ec2/latest/instancetypes/co.html): c5.4xlarge 16 vCPUs, 32 GiB; c5.metal 96 vCPUs, 48 cores, 2 threads per core, 192 GiB
- [Linux kernel documentation: KVM-specific MSRs](https://docs.kernel.org/virt/kvm/x86/msr.html): MSR_KVM_STEAL_TIME; struct kvm_steal_time; steal: time in which the vCPU did not run, idle time not counted; preempted flag
- [Google Cloud: Overcommit CPUs on sole-tenant VMs](https://cloud.google.com/compute/docs/nodes/overcommitting-cpus-sole-tenant-vms): minimum number of CPUs; vCPUs share threads with degraded performance; overcommit for underutilized workloads with uncorrelated bursts; overcommit ratio 1.0; critical workloads may not tolerate overcommit
- [Agache et al., Firecracker: Lightweight Virtualization for Serverless Applications (NSDI 2020)](https://www.usenix.org/system/files/nsdi20-paper-agache.pdf): 2 (soft allocation goal; up to 8,000 functions on a 1 TB server; oversubscription as a statistical bet); 6 (oversubscription tested above 20x, production up to 10x)
- [Barham et al., Xen and the Art of Virtualization (SOSP 2003)](https://www.cl.cam.ac.uk/research/srg/netos/papers/2003-xensosp.pdf): abstract and 1 (commodity guest operating systems at a few percent overhead; paravirtualization)
