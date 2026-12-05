## Overview

Exact global recency tracking has costs that an in-memory server may avoid with sampled policies and candidate pools. Sampling can choose a useful victim without inspecting every key, but it can miss the globally oldest or least frequent resident.

## How it works

- **Candidate selection:** The example takes candidates from a fixed reproducible order and chooses the oldest within that sample. It compares that victim with the known globally oldest resident. This illustrates approximation only: Valkey policies also use their own sampling, metadata and candidate-pool logic, while LFU and LRU have different ranking semantics.
- **Worked example:** At time ten the fixed sampling order is d, c, b, a with last-access times nine, seven, five and one. Sampling only d evicts a one-tick-idle resident, while sampling all four finds a at nine ticks idle. The engine uses its own sampling and candidate-pool policy; the fixed order is only a reproducible illustration.
- **Operational decisions:** Measure hit rate, latency, eviction pressure and metadata overhead together when changing a policy or sample setting. A larger sample may improve a decision while adding CPU work. Workload scans and hot keys matter, so a small example cannot establish the best production policy.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
current tick=10
sample order: d(last=9), c(7), b(5), a(1)
one sample: evict d, idle=1
four samples: evict a, idle=9
actual server selection is approximate and policy-dependent
```

## Try it

1. Press play at the defaults. With Candidates in the fixed sample = 1, the Victim idle ticks reading is 1.
2. Sample all four residents. With Candidates in the fixed sample = 4, the Victim idle ticks reading is 9.
3. Sample only the first two candidates. With Candidates in the fixed sample = 2, the Victim idle ticks reading is 3.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/evict.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/evict.c)
