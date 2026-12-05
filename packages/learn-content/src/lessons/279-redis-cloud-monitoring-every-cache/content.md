## Overview

Managed cache observability must explain each customer workload as well as fleet health. Hit rate is one useful signal, but latency, memory, evictions, connection pressure and replication progress answer different questions. A high hit ratio can coexist with poor tail latency.

## How it works

- **Mechanism:** Compute hit rate as hits divided by hits plus misses over the same observation window. Counters need delta or reset-aware handling before becoming interval rates. The example uses explicit sample counts and marks a zero-observation rate unavailable instead of treating no traffic as a measured zero-percent hit rate.
- **Worked example:** Eight hits and two misses give an eighty-percent hit rate over ten observations. Two hits and eight misses give twenty percent. With zero total observations the metric is unavailable rather than a measured zero-percent workload, and latency and memory pressure need separate signals.
- **Operational decisions:** Keep tenant and resource labels useful without exposing keys or creating unbounded metric cardinality. Distinguish cache misses from errors and evictions from expiry. Alert on customer impact and actionable saturation signals, and treat missing exporter data as missing evidence rather than automatic health.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
observations: hits=8, misses=2
hit-rate: 8 / (8+2) = 80 percent
zero-total-observations: unavailable
other-signals: latency, memory, evictions, replicas, connections
```

## Try it

1. Press play at the defaults. With Observed cache hits = 8, Observed cache misses = 2, the Cache hit percent reading is 80.
2. Observe two hits and eight misses. With Observed cache hits = 2, Observed cache misses = 8, the Cache hit percent reading is 20.
3. Observe eight hits and no misses. With Observed cache hits = 8, Observed cache misses = 0, the Cache hit percent reading is 100.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey command: INFO](https://valkey.io/commands/info/)
