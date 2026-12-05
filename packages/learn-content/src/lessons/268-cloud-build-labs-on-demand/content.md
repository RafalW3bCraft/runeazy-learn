## Overview

An on-demand cloud lab gives a learner isolated resources with a bounded lifetime. The lifecycle includes provisioning, credentials, seed state, reset, active use and cleanup. A successful create operation is only the beginning of operating a dependable sandbox service.

## How it works

- **Mechanism:** Combine resource ownership, expiry policy and activity leases before deciding a lab is eligible for cleanup. The example retains a young lab or one protected by an active lease, and marks an old idle lab eligible. It evaluates a snapshot of policy without issuing destructive resource operations.
- **Worked example:** The example has one provisioned lab and a sixty-minute TTL. A ninety-minute idle lab is eligible for cleanup, while a younger lab or an active learner lease retains it. Production cleanup must check ownership, activity, backups and resource dependencies atomically enough to avoid deleting live work.
- **Operational decisions:** Set resource budgets and network boundaries for every learner, and reconcile failed setup or teardown. Recheck activity at deletion time and remove dependencies in a safe order. The Kubernetes TTL reference covers cleanup of finished Jobs; a learner lease and a full cloud-lab lifecycle are additional platform policies.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
lab-owner: learner-42
idle-TTL: 60 minutes
lab-age: 90 minutes
active-lease: false
policy-result: eligible, then recheck before teardown
```

## Try it

1. Press play at the defaults. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 0.
2. Inspect the lab at thirty minutes. With Lab age minutes = 30, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 1.
3. Protect the ninety-minute lab with an active learner lease. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = On, the Live sandboxes reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Kubernetes docs: Automatic Cleanup for Finished Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/ttlafterfinished/)
