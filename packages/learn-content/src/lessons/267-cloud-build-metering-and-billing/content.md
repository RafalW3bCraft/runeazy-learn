## Overview

Cloud billing starts with resource measurements whose units, ownership and intervals are clear. Compute time, allocated storage, transferred bytes and I/O counts represent different products. A customer invoice should be traceable from its rate policy back to deduplicated usage evidence.

## How it works

- **Mechanism:** Integrate a resource quantity over time to build the corresponding usage unit. The example accumulates one constant storage allocation in GiB-hours. Real allocation changes require interval boundaries, and CPU usage, provisioned vCPU time and instance uptime are distinct meters rather than interchangeable names.
- **Worked example:** Ten allocated GiB observed for four hours produces forty GiB-hours. CPU time, I/O and backup storage require separate meters and rate policies. The example accumulates one unit without inventing a currency price or combining incompatible units.
- **Operational decisions:** Version meter definitions and price policies, handle retries without duplicate charges and reconcile missing or late events. Preserve ownership through resource deletion and support adjustments with an audit trail. A telemetry system supplies observations, while a billing ledger and commercial rules determine the invoice.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
resource: volume-42
tenant: A
allocation: 10 GiB
interval: 4 hours
usage: 40 GiB-hours
price: separate versioned rate policy
```

## Try it

1. Press play at the defaults. With Allocated storage GiB = 10, Measured hours = 4, the Storage GiB-hours reading is 40.
2. Measure only two hours. With Allocated storage GiB = 10, Measured hours = 2, the Storage GiB-hours reading is 20.
3. Allocate twenty GiB for four hours. With Allocated storage GiB = 20, Measured hours = 4, the Storage GiB-hours reading is 80.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Ceilometer docs: Measurements](https://docs.openstack.org/ceilometer/latest/admin/telemetry-measurements.html)
