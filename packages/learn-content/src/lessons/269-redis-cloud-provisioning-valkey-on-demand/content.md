## Overview

A managed Valkey service turns a cache request into a running process, memory budget, network endpoint and credentials. Each step can succeed or fail independently. The platform needs persistent desired state so a retry can complete the same customer request safely.

## How it works

- **Mechanism:** Allocate resources under a stable operation identity, render validated configuration, start the cache and verify readiness before publishing its endpoint. Reconciliation discovers existing resources instead of creating another unrelated instance after a timeout. The experiment retries a failed user-setup phase and counts leftover extra servers.
- **Worked example:** The first create attempt allocates a host and disk but fails before user setup. A second attempt succeeds. Reusing resource identities by request key or compensating the failed allocation avoids leaving the first extra server behind.
- **Operational decisions:** Validate engine version, memory class, network placement and authentication policy before allocation. Reserve capacity consistently with quotas and expose progress to the customer. A port accepting connections is weaker than a ready service with the intended ACLs, persistence policy and monitoring attached.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
operation: cache-create-42
intent: memory-64MiB, version-approved, private-endpoint
phases: reserve -> allocate -> configure -> verify -> publish
retry: reconcile the same operation identity
```

## Try it

1. Press play at the defaults. With Reuse a stable request key = Off, Remove the failed attempt resources = Off, the Extra servers reading is 1.
2. Reuse the create request key on retry. With Reuse a stable request key = On, Remove the failed attempt resources = Off, the Extra servers reading is 0.
3. Compensate failed resources before retry. With Reuse a stable request key = Off, Remove the failed attempt resources = On, the Extra servers reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Administration](https://valkey.io/topics/admin/)
