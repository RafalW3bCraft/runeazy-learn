## Overview

A cloud host operating system supplies the kernel, networking, storage access and agent environment beneath tenant workloads. Standardized images reduce accidental differences, but a fleet still drifts through interrupted updates, manual changes and inconsistent configuration.

## How it works

- **Mechanism:** Store a desired image revision and compare it with observed host state. Reconciliation eventually brings hosts to the intended revision through a controlled rollout. The experiment reports final drift across three hosts and deliberately does not represent live migration or reboot safety.
- **Worked example:** Three hosts begin at revisions one, one and two. Revision-two intent reports two drifted hosts. The rollout-complete switch sets each host to the desired revision; it is a final-state model, not a simultaneous production reboot command.
- **Operational decisions:** Use immutable images or reproducible configuration with verified artifacts and a staged rollout. Drain workloads when an update requires interruption, monitor canaries and keep a rollback plan. Check kernel, hypervisor and storage compatibility together rather than treating an OS revision string as a complete health signal.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
desired-image: revision-2
host-a: revision-1
host-b: revision-1
host-c: revision-2
rollout: canary -> observe -> expand
```

## Try it

1. Press play at the defaults. With Desired image revision = 2, Model completed rollout = Off, the Hosts with drift reading is 2.
2. Complete the rollout to revision two. With Desired image revision = 2, Model completed rollout = On, the Hosts with drift reading is 0.
3. Inspect revision-one intent without a rollout. With Desired image revision = 1, Model completed rollout = Off, the Hosts with drift reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Fedora CoreOS documentation](https://docs.fedoraproject.org/en-US/fedora-coreos/)
