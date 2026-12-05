## Overview

A skiplist adds forward links at several levels to an ordered sequence. Tall links can skip many members before a search descends toward a precise position. Some sorted-set encodings use this structure together with a dictionary, while smaller values can use compact encodings.

## How it works

- **Forward levels:** The example builds sixteen ordered members with deterministic tower heights based on powers of two, then follows forward links from high levels to low levels. It records actual traversed links. Real skiplist level selection is probabilistic, and the fixed favorable path to member sixteen is not a guarantee for arbitrary inserted data.
- **Worked example:** Sixteen ordered example members have fixed towers based on powers of two. Searching thirteen follows links to eight, twelve and thirteen. Fifteen takes four forward links and sixteen one tall link. Real insertion chooses levels probabilistically; this example fixes them so the path can be replayed.
- **Operational decisions:** Distinguish rank, score lookup and range iteration costs. Inspect compact-to-expanded encoding changes and account for both member lookup and ordered access structures. The model searches numeric members in one static ordering rather than emulating concurrent updates, span maintenance or every sorted-set command.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
fixed towers: member 8 has a high forward level
search 13: head -> 8 -> 12 -> 13
search 15: head -> 8 -> 12 -> 14 -> 15
search 16: head -> 16
real insertion: probabilistic levels
```

## Try it

1. Press play at the defaults. With Target member number = 13, the Traversed forward links reading is 3.
2. Search for member fifteen. With Target member number = 15, the Traversed forward links reading is 4.
3. Search for member sixteen. With Target member number = 16, the Traversed forward links reading is 1.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/t_zset.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/t_zset.c)
