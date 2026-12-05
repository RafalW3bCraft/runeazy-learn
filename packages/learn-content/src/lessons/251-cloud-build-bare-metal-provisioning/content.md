## Overview

Bare-metal provisioning turns a discovered physical machine into a verified host ready for workloads. Discovery, firmware interaction, network boot, OS deployment and configuration are separate stages. Each stage needs an observable outcome and a safe recovery path.

## How it works

- **Mechanism:** Keep a stable machine identity and desired state while progressing through a provisioning state machine. PXE or another supported boot mechanism starts an installation environment; tools such as Ironic coordinate drivers and deployment steps. The example stops at an injected failed stage until its retry is enabled.
- **Worked example:** The machine passes discovery, network boot, OS installation, configuration and verification. An injected install failure prevents readiness. A successful retry resumes the same machine identity and completes the remaining stages instead of allocating another server.
- **Operational decisions:** Separate management credentials and networks from tenant traffic. Verify disk selection, image identity and final host health before advertising capacity. Reconcile interrupted operations instead of assuming an HTTP timeout means nothing happened. Production provisioning also needs cleaning and secure reuse between tenants.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
machine: host-42
desired: ready
phases: discover -> boot -> install -> configure -> verify
retry-key: host-42
ready-only-after: verify
```

## Try it

1. Press play at the defaults. With Injected failed stage = None, Retry the same machine successfully = Off, the Ready hosts reading is 1.
2. Fail the install stage. With Injected failed stage = Install, Retry the same machine successfully = Off, the Ready hosts reading is 0.
3. Retry the same machine after install failure. With Injected failed stage = Install, Retry the same machine successfully = On, the Ready hosts reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Ironic docs: Bare Metal Service User Guide](https://docs.openstack.org/ironic/latest/user/index.html)
