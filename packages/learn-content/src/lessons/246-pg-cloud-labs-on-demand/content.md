## Overview

A learning platform can create disposable PostgreSQL environments for each learner. Provisioning, isolation and cleanup must work together so experiments are useful without leaking resources or deleting active work. A timer alone is an incomplete lifecycle policy.

## How it works

- **Mechanism:** Label each sandbox with its owner, creation time and lifecycle state. Idle expiry can mark it eligible for cleanup, but an active learner lease protects current work. The experiment evaluates one lab at a snapshot in time; production deletion needs a fresh authorization and activity check plus dependency-aware teardown.
- **Worked example:** The example has one provisioned lab and a sixty-minute TTL. A ninety-minute idle lab is eligible for cleanup, while a younger lab or an active learner lease retains it. Production cleanup must check ownership, activity, backups and resource dependencies atomically enough to avoid deleting live work.
- **Operational decisions:** Use isolated credentials and bounded resource budgets, seed reproducible data and expose clear reset behavior. Sweep orphaned resources and reconcile failed deletion steps. The referenced Kubernetes TTL controller describes one cleanup mechanism; extending a database lab lease is a platform policy, not a built-in PostgreSQL feature.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Production cleanup must check ownership, activity, backups and resource dependencies atomically enough to avoid deleting live work. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "lab": "learner-42", "ageMinutes": 90, "idleTtlMinutes": 60, "activeLease": false, "action": "eligible-for-cleanup" }
```

## Try it

1. Press play at the defaults. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 0.
2. Inspect the lab at thirty minutes. With Lab age minutes = 30, Idle lab TTL minutes = 60, An active learner lease exists = Off, the Live sandboxes reading is 1.
3. Protect the ninety-minute lab with an active learner lease. With Lab age minutes = 90, Idle lab TTL minutes = 60, An active learner lease exists = On, the Live sandboxes reading is 1.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Production cleanup must check ownership, activity, backups and resource dependencies atomically enough to avoid deleting live work. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [Kubernetes docs: Automatic Cleanup for Finished Jobs](https://kubernetes.io/docs/concepts/workloads/controllers/ttlafterfinished/)
