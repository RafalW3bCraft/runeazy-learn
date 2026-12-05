## Overview

A managed cache can meter allocated memory over time and count customer requests as separate usage quantities. The product contract defines which operations count and whether allocation or actual consumption is billed. The ledger must preserve those definitions across retries and resource deletion.

## How it works

- **Mechanism:** For a constant allocation, memory multiplied by elapsed time yields a memory-time quantity. The example uses MiB-hours with no currency rate. Request counts, bandwidth and backup storage have different units, so they require separate observations rather than being added into the same raw counter.
- **Worked example:** A 64 MiB allocation held for four hours produces 256 MiB-hours. Doubling allocation doubles this usage quantity. Request count, bytes transferred and backup storage are separate meters; the example contains no currency price or claim about any provider billing policy.
- **Operational decisions:** Record tenant, resource, interval and deduplication identity for every usage event. Split intervals when allocation changes, handle late samples and preserve evidence for adjustments. Keep pricing versioned separately from usage and reconcile invoices to immutable records rather than relying only on a resettable dashboard counter.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
tenant: A
cache-allocation: 64 MiB
interval: 4 hours
usage: 256 MiB-hours
requests: separate counter and rate definition
currency: applied later through a versioned policy
```

## Try it

1. Press play at the defaults. With Allocated cache memory = 64 MiB, Allocation interval = 4 h, the Memory MiB-hours reading is 256.
2. Allocate 128 MiB for the same four hours. With Allocated cache memory = 128 MiB, Allocation interval = 4 h, the Memory MiB-hours reading is 512.
3. Measure 64 MiB for only two hours. With Allocated cache memory = 64 MiB, Allocation interval = 2 h, the Memory MiB-hours reading is 128.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: INFO](https://valkey.io/commands/info/)
