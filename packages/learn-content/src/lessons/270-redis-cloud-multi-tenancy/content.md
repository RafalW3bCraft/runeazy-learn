## Overview

Managed caches can isolate customers with separate processes or other explicit service boundaries. Shared infrastructure still needs per-tenant ownership and authorization. Database numbers and key prefixes alone do not provide a universal security boundary for a public cache service.

## How it works

- **Mechanism:** Authenticate the caller, resolve a trusted tenant scope and authorize each resource access. Separate processes can provide distinct memory limits, command queues and configurations, while host and operator access remain shared dependencies. The owner-check example illustrates cross-tenant authorization without simulating process isolation.
- **Worked example:** One allowed read and two cross-tenant read attempts use explicit owner labels. Enforcing the illustrated tenant check returns no other tenant data. Authentication, database roles and trusted context construction are prerequisites beyond this simple owner comparison.
- **Operational decisions:** Test credentials against another customer endpoint, backup, snapshot and support path. Scope command permissions and key patterns deliberately when using ACLs. Keep tenant identity intact through poolers and proxies; a shared network path or a naming convention is not proof that an unauthorized command will be rejected.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
tenant-A -> process-A -> memory-budget-A
tenant-B -> process-B -> memory-budget-B
request-owner-check: required before endpoint or backup access
shared-host-controls: CPU, network, operator privileges
```

## Try it

1. Press play at the defaults. With Enforce tenant scope on access = On, the Cross-tenant reads reading is 0.
2. Bypass tenant filtering. With Enforce tenant scope on access = Off, the Cross-tenant reads reading is 2.
3. Restore the tenant boundary. With Enforce tenant scope on access = On, the Cross-tenant reads reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://valkey.io/topics/acl/)
