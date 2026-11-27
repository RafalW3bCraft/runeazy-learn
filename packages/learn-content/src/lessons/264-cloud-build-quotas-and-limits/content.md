## Overview

Quotas bound customer allocations while rate limits and admission controls bound different kinds of demand. A cloud needs all of them to protect finite shared capacity. An allocation quota is not a guarantee that the requested hardware is available at this moment.

## How it works

- **Mechanism:** Check requested work against both tenant policy and the shared available budget. The example illustrates admission slots, with tenant A arriving first and tenant B sharing the remaining capacity. Lowering A admission cap can leave room for B, but it cannot increase the total physical budget.
- **Worked example:** Tenant A requests eight work slots first and tenant B requests four. With eight total slots and no tighter cap, A consumes them all. A cap of four leaves four for B; a smaller shared budget can still constrain both.
- **Operational decisions:** Track reservations atomically enough to avoid concurrent requests exceeding a quota, release them on confirmed failure and reconcile abandoned operations. Keep quota scope and units explicit. The slot experiment explains bounded admission, while persistent CPU, memory and volume allocations need their own ledgers.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
shared-admission-budget: 8 slots
tenant-A-demand: 8 slots
tenant-A-cap: 4 slots
tenant-B-demand: 4 slots
allocation-quota-and-API-rate-limit: separate policies
```

## Try it

1. Press play at the defaults. With Available work slots = 8, Tenant A admission cap = 8, the Tenant B admitted work reading is 0.
2. Cap tenant A at four slots. With Available work slots = 8, Tenant A admission cap = 4, the Tenant B admitted work reading is 4.
3. Reduce shared capacity to four with the same cap. With Available work slots = 4, Tenant A admission cap = 4, the Tenant B admitted work reading is 0.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Primary reference](https://docs.openstack.org/nova/latest/admin/quotas.html)
