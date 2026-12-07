## Overview

A cloud runs customers' virtual machines with two programs. KVM, a module of the Linux kernel, lets guest code run directly on the CPU in hardware virtualization; QEMU, an ordinary process, gives each VM its devices and its memory. Here one Proxmox VE host, built on KVM and QEMU, runs VMs of 4 vCPUs and 8 GiB each. You choose how many VMs share the host, how busy their CPUs are and how ballooning hands memory back. The host size (16 CPU threads, 64 GiB of RAM, 4 GiB for the host itself, 8 GiB of swap) and each guest's 3.5 GiB working set are this example's values.

## How it works

- **Every vCPU is a host thread:** for each virtual CPU, QEMU creates a thread on the host, which calls the KVM_RUN ioctl to run guest code until the guest needs something the host must handle. The host's scheduler shares its CPU threads between these threads like any other. Proxmox VE calls it perfectly safe for all VMs together to have more vCPUs than the host has cores, but refuses to start a single VM with more vCPUs than the host has. Five VMs here are 20 vCPUs on 16 threads.
- **Steal time is waiting to run:** when more vCPU threads want to run than there are CPU threads, some wait. KVM writes each vCPU's waiting time into a structure the guest reads, its steal time: the time the vCPU did not run, idle time not counted. The guest shows it in the steal column of /proc/stat and in top. This example shares the threads equally: ten VMs all 100% busy are 40 runnable vCPUs on 16 threads, so each waits 60% of the time.
- **Guest memory is QEMU memory:** QEMU gives KVM a range of its own memory as the guest's RAM, so every page a guest uses is a page of the host. A Linux guest fills spare memory with page cache, so this example takes every guest to hold all it is given. Five fixed 8 GiB VMs plus 4 GiB for the host use 44 GiB of the 64.
- **The balloon gives memory back:** a VM whose minimum memory is set lower than its memory gets auto-ballooning. Every 10 s, the pvestatd daemon compares host RAM use with a target, 80% by default, and asks each VM's balloon driver, through QEMU's balloon command, to grow or shrink, by at most 100 MiB per VM per round. Ten VMs then share 51.2 GiB minus 4 GiB: 4.72 GiB each, with 32.8 GiB handed back. Getting there takes 34 rounds, 340 s.
- **A low minimum makes guests swap:** a VM never goes below its minimum, so a minimum of 4 GiB keeps the guest's 3.5 GiB working set in memory, but with 12 or more VMs the host goes past its target. A minimum of 2 GiB keeps the host at 80% even with 16 VMs, at 2.95 GiB each: the guest itself then swaps its own processes, as the Proxmox VE guide warns.
- **Past swap the OOM killer stops a VM:** with ballooning off, guests keep all 8 GiB. Ten of them want 84 GiB, 20 more than the host has. The host swaps guest memory out, slowing every VM, until the swap volume is full, at most 8 GB by the installer's default; then the kernel's OOM killer picks the process using the most memory, a QEMU process, and that VM stops as if its power were cut. Here two VMs are killed.

## Try it

1. Press play at the defaults: 5 VMs, 40% busy, ballooning with a minimum of 4 GiB. **Host memory used** reads 44 GiB and **Steal time** 0%.
2. Set **VMs on the host** to 10. pvestatd shrinks every balloon. **Memory per guest** reads 4.72 GiB and **Host memory used** 51.2 GiB.
3. Set **Ballooning** to off, fixed 8 GiB. The host fills its swap and the OOM killer stops VMs. **VMs killed by OOM** reads 2.
4. Set **Ballooning** back to a minimum of 4 GiB and **Guest CPU busy** to 100%. **Steal time** reads 60%.

## Sources

- [Proxmox VE Administration Guide: QEMU/KVM Virtual Machines (9.3.1)](https://pve.proxmox.com/pve-docs/chapter-qm.html): one QEMU thread per vCPU; overcommitting cores across VMs is safe, but not within one VM; fixed and automatic memory allocation, the 80% target, Shares and its worked example, swapping and the OOM killer as last resort; leave 1 GB to the host
- [Proxmox VE Administration Guide: Host System Administration (9.3.1)](https://pve.proxmox.com/pve-docs/chapter-sysadmin.html): RAM usage target for ballooning, pvenode config set --ballooning-target; Kernel Samepage Merging on by default, and why a host for other people's VMs may turn it off
- [Proxmox VE Administration Guide: Installing Proxmox VE (9.3.1)](https://pve.proxmox.com/pve-docs/chapter-pve-installation.html): swapsize defaults to the size of installed memory, at least 4 GB and at most 8 GB, on ext4 or xfs
- [pve-manager source: PVE/AutoBalloon.pm](https://git.proxmox.com/?p=pve-manager.git;a=blob;f=PVE/AutoBalloon.pm) and [PVE/Service/pvestatd.pm](https://git.proxmox.com/?p=pve-manager.git;a=blob;f=PVE/Service/pvestatd.pm): goal = memtotal x target / 100 - memused; at most 100 MiB of change per VM per run; VMs without a minimum are skipped; pvestatd's 10 s update loop
- [Linux kernel docs: KVM-specific MSRs](https://docs.kernel.org/virt/kvm/x86/msr.html): MSR_KVM_STEAL_TIME and struct kvm_steal_time, steal as the time the vCPU did not run, idle excluded
- [Linux kernel docs: The Definitive KVM API Documentation](https://docs.kernel.org/virt/kvm/api.html): KVM_RUN runs a guest virtual CPU; vCPU ioctls are issued from the thread that created the vCPU; KVM_SET_USER_MEMORY_REGION backs guest memory with the VMM's own memory
- [Linux kernel docs: The /proc Filesystem](https://docs.kernel.org/filesystems/proc.html): the steal column of /proc/stat, involuntary wait; oom_score_adj and the OOM killer's badness score from a process's memory use
- [QEMU QMP Reference Manual: balloon](https://www.qemu.org/docs/master/interop/qemu-qmp-ref.html): balloon sets the target logical size of the VM; it only issues a request to the guest
