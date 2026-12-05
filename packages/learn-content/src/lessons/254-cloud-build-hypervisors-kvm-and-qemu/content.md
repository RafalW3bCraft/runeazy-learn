## Overview

KVM and QEMU cooperate to run virtual machines on Linux hosts. KVM exposes hardware-assisted virtualization through the kernel, while QEMU supplies a machine model and userspace components. Guest memory and virtual devices still consume real host resources.

## How it works

- **Mechanism:** A VM has virtual CPUs, memory and device interfaces, but the host must schedule and account for them. Reserve resources for host services before admitting guest demand. This simulation counts requested guest memory against an explicit reserve; it does not emulate instructions or calculate real hypervisor overhead.
- **Worked example:** The host has 32 GiB, reserves four for host processes, and receives three eight-GiB guest requests. Four GiB remain unreserved. A fourth guest exceeds that admission budget; the zero counter is not permission to overcommit the missing memory.
- **Operational decisions:** Treat CPU overcommit, memory commitments and device passthrough as separate policies. Patch the host and virtual device stack, restrict management access and validate tenant isolation. A zero unreserved-memory counter can indicate exceeded requests, so inspect the fit decision rather than using the displayed floor as an admission approval.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
host-memory: 32 GiB
host-reserve: 4 GiB
guest-requests: 3 x 8 GiB
unreserved: 4 GiB
engine: Linux KVM with QEMU userspace machine model
```

## Try it

1. Press play at the defaults. With Host memory = 32 GiB, Eight-GiB VM requests = 3, Host and hypervisor reserve = 4 GiB, the Unreserved host GiB reading is 4.
2. Request a fourth eight-GiB guest. With Host memory = 32 GiB, Eight-GiB VM requests = 4, Host and hypervisor reserve = 4 GiB, the Unreserved host GiB reading is 0.
3. Use three guests and an eight-GiB host reserve. With Host memory = 32 GiB, Eight-GiB VM requests = 3, Host and hypervisor reserve = 8 GiB, the Unreserved host GiB reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [QEMU docs: Introduction](https://www.qemu.org/docs/master/system/introduction.html)
