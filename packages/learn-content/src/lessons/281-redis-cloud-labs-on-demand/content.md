## Overview

A disposable cache lab gives each learner isolated credentials, seed data and predictable reset behavior. Its lifecycle must reclaim unused capacity while protecting active sessions. Creating a process with a timer is only one part of operating the learning environment.

## How it works

- **Mechanism:** Combine a trusted owner, lifecycle state, idle expiry and current learner lease before deciding a sandbox is eligible for cleanup. The snapshot-time example retains a young lab or one protected by an active lease. It does not issue deletion commands or claim that a cache TTL is a platform resource lifecycle controller.
- **Worked example:** The example has one provisioned lab and a sixty-minute TTL. A ninety-minute idle lab is eligible for cleanup, while a younger lab or an active learner lease retains it. Production cleanup must check ownership, activity, backups and resource dependencies atomically enough to avoid deleting live work.
- **Operational decisions:** Bound memory and permitted commands, prevent cross-learner access and seed reproducible examples. Reconcile failed creation and teardown, recheck activity before deletion and remove dependent endpoints and credentials. Make reset behavior clear so a learner knows whether their dataset or the whole sandbox is being replaced.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
owner: learner-42
process: isolated-cache-42
idle-TTL: 60 minutes
active-lease: checked before cleanup
reset: recreate approved seed data
teardown: recheck owner and activity, then reconcile dependencies
```

## Try it

1. Press play at the defaults. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 0.
2. Inspect the lab at thirty minutes. With Lab age minutes = 30, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 1.
3. Protect the ninety-minute lab with an active learner lease. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = On, the Live sandboxes reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Administration](https://valkey.io/topics/admin/)
