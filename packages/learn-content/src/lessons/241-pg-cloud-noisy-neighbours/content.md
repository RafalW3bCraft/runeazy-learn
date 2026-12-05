## Overview

Shared database hosts can suffer when one tenant consumes a constrained resource. CPU, memory, I/O, connections and maintenance each need an isolation policy. A single connection-count limit cannot fairly allocate every dimension of work.

## How it works

- **Mechanism:** Admission control bounds concurrent work before it enters a shared bottleneck. The example has eight slots: tenant A requests eight before tenant B requests four. A per-tenant cap leaves capacity for B, while a smaller total budget can still prevent both tenants from receiving their desired service.
- **Worked example:** Tenant A requests eight work slots first and tenant B requests four. With eight total slots and no tighter cap, A consumes them all. A cap of four leaves four for B; a smaller shared budget can still constrain both.
- **Operational decisions:** Combine workload-aware admission with operating-system resource controls, query timeouts and observable service objectives. PostgreSQL does not provide a universal per-role CPU quota that replaces host isolation. Track queue wait and rejected work per tenant so fairness improvements are visible rather than inferred from average host utilization.
- **Model boundaries:** The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A cap of four leaves four for B; a smaller shared budget can still constrain both. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Inspect the operation

The following example is illustrative; run SQL only against a database with the stated objects and prerequisites.

```text
{ "hostWorkSlots": 8, "tenantAAdmissionCap": 4, "tenantBRequestedSlots": 4, "policy": "bounded-admission-example" }
```

## Try it

1. Press play at the defaults. With Available work slots = 8, Tenant A admission cap = 8, the Tenant B admitted work reading is 0.
2. Cap tenant A at four slots. With Available work slots = 8, Tenant A admission cap = 4, the Tenant B admitted work reading is 4.
3. Reduce shared capacity to four with the same cap. With Available work slots = 4, Tenant A admission cap = 4, the Tenant B admitted work reading is 0.

## Model limits

The interactive stage is a bounded teaching example and does not run a PostgreSQL server or allocate cloud resources. A cap of four leaves four for B; a smaller shared budget can still constrain both. Compare the trace with the documented mechanism and verify real behavior on the intended database version before applying a configuration change.

## Sources

- [Kubernetes docs: Resource Management for Pods and Containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
