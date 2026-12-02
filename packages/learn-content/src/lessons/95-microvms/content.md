## Overview

A **microVM** is a virtual machine stripped down to what a serverless function needs. AWS built **Firecracker** for Lambda and Fargate: it keeps Linux's KVM for running virtual CPUs and replaces the usual device emulator, QEMU, with a small virtual machine monitor of about 50,000 lines of Rust. Each function runs with its own guest Linux kernel, so a tenant's code never calls the host kernel directly. Its code runs straight on the CPU until it touches a device; then the work crosses a narrow, jailed boundary. This lesson follows that boundary, compares it with a container, and sizes the pool of pre-booted microVMs that hides boot time. It is a teaching model: the paths and the pool arithmetic are exact, but no timing other than the paper's 125 ms boot is modelled.

## How it works

- **The virtualization boundary:** guest code runs natively on the CPU in a virtual machine that KVM sets up, so arithmetic and memory access need no help from the host. The guest has its own kernel; when it needs a device it can only reach the virtual devices the monitor provides. A container, by contrast, runs on the host kernel itself.
- **Exits to the VMM:** a virtio driver in the guest writes to a device's queue-notify register. That memory access is not real memory, so KVM stops the virtual CPU and its KVM_RUN call returns to the Firecracker process with an MMIO exit. Firecracker reads the request from the queue, does the real I/O on a tap device or an image file, and signals completion with a virtual interrupt.
- **A minimal monitor in a jail:** Firecracker offers only virtio network and block devices, a serial console and part of a PS/2 keyboard controller, with no BIOS, no PCI and no legacy devices. One Firecracker process runs per microVM, started by a jailer that puts it in a chroot, in its own pid and network namespaces, without privileges, behind a seccomp-bpf filter that the 2020 paper says allows 24 syscalls and 30 ioctls.
- **MicroVMs and containers:** containers share the host's kernel and rely on seccomp and namespaces to narrow what each one can call, so a bug in a reachable part of that kernel is shared by every container on the host. A microVM's tenant must first get through its own guest kernel, then the KVM boundary, then a jailed process that may make only a few syscalls. Firecracker's design treats every guest vCPU as running malicious code.
- **Pools of pre-booted microVMs:** Firecracker boots to application code in under 125 ms, which is still too slow for a request that is waiting. Lambda keeps a small pool of pre-booted microVMs, and the paper sizes it with Little's law: pool = creation rate x boot time, one pooled microVM for every 8 creations a second.

## Try it

1. Press play at the defaults: the guest does a disk write in a microVM, 40 new sandboxes a second, a pool of 5. The write leaves the VM once: **VM exits per request** reads 1. **Requests that waited** reads 0 of 80.
2. Set **Guest does** to Pure computation. **VM exits per request** reads 0: the function's arithmetic runs on the CPU without the host.
3. Set **Guest does** to An exploit attempt. The malformed device access reaches the jailed VMM, whose next forbidden syscall kills only that process. **Other tenants exposed** reads none and **Layers to the host** reads 3.
4. Keep the exploit and set **Isolation** to Container (shared kernel). The crafted syscall goes straight to the host kernel: **Kernels shared** reads 1 and **Other tenants exposed** reads all.
5. Set **Isolation** back to MicroVM, **Guest does** to A disk write and **Pre-booted pool** to 4. At 40 a second a pool needs 40 x 0.125 = 5. **Requests that waited** reads 16 of 80 and **Mean wait** 25 ms.

## Model limits

This is a teaching model. The exploit is hypothetical: it assumes a bug in the VMM in one case and a reachable bug in the shared kernel in the other, to show where each design contains it; it is not a claim about any real vulnerability. One request takes one VM exit here; real I/O can take several, and virtio batches requests. The pool model boots on demand without limit, while the paper reports at most 150 microVM creations a second per host. Figures from the Firecracker paper describe the 2020 version; check current releases before relying on them.

## Sources

- [Agache et al., Firecracker: Lightweight Virtualization for Serverless Applications (NSDI 2020)](https://www.usenix.org/conference/nsdi20/presentation/agache): 1 Introduction (under 5 MB overhead, under 125 ms boot, 150 microVMs a second); 3 (KVM kept, QEMU replaced, about 50k lines of Rust); 3.1 Device Model; 3.4.1 Jailer (seccomp-bpf: 24 syscalls, 30 ioctls); 4.1 Inside AWS Lambda (slots, pre-booted pool, Little's law)
- [Firecracker design document](https://github.com/firecracker-microvm/firecracker/blob/main/docs/design.md): Threat Containment ("all vCPU threads are considered to be running malicious code"); Sandboxing; one microVM per Firecracker process; rate limiting with token buckets
- [Linux kernel documentation: The Definitive KVM API Documentation](https://docs.kernel.org/virt/kvm/api.html): 4.2 KVM_CREATE_VM, 4.7 KVM_CREATE_VCPU, 4.10 KVM_RUN, 4.35 KVM_SET_USER_MEMORY_REGION (MMIO exits)
