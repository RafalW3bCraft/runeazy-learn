## Overview

A managed database API turns one customer request into several dependent resources. Hosts, disks, network policy, credentials and endpoint publication can fail independently. Provisioning succeeds when reconciliation can safely resume after any partial failure.

## How it works

- **Mechanism:** Store desired state with a stable operation identity, then reconcile actual resources toward it. Resource creation must be repeatable or discoverable through stable identities. When a later phase fails, an operator can resume the same operation or compensate earlier allocations according to a deliberate lifecycle policy.
- **Worked example:** The first create attempt allocates a host and disk but fails before user setup. A second attempt succeeds. Reusing resource identities by request key or compensating the failed allocation avoids leaving the first extra server behind.
- **Operational decisions:** Expose an operation status instead of pretending a long create is one atomic HTTP request. Separate readiness from resource existence, protect secrets, and test interruption after each allocation. The simulation retries after user setup fails and counts extra hosts; it does not call a cloud API or allocate infrastructure.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Reusing resource identities by request key or compensating the failed allocation avoids leaving the first extra server behind. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "requestId": "create-42", "desired": "database-ready", "phase": "user-setup", "retryPolicy": "reconcile-same-resources" }
```

## Try it

1. Press play at the defaults. With Reuse a stable request key = Off, Remove the failed attempt resources = Off, the Extra servers reading is 1.
2. Reuse the create request key on retry. With Reuse a stable request key = On, Remove the failed attempt resources = Off, the Extra servers reading is 0.
3. Compensate failed resources before retry. With Reuse a stable request key = Off, Remove the failed attempt resources = On, the Extra servers reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. Reusing resource identities by request key or compensating the failed allocation avoids leaving the first extra server behind. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [Kubernetes docs: Controllers](https://kubernetes.io/docs/concepts/architecture/controller/)
