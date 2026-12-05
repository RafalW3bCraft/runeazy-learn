## Overview

An append-only file can contain many historical commands whose intermediate effects are no longer needed to reconstruct the final dataset. Rewriting creates a smaller recoverable representation. It must also account for new writes that arrive while the base representation is being produced.

## How it works

- **Replay-equivalent compaction:** The example replays repeated SET commands to compute final state and emits one final SET per remaining key. Replaying those two compact records yields the same values as the original example log. A real rewrite can use different base formats and must preserve a consistent boundary with incremental writes.
- **Worked example:** Four SET operations replace x successively and one SET stores y. Replaying all five records yields the same final key values as two SET records containing the final values. The three redundant records can be removed in this example; live rewrite also must preserve writes arriving during the rewrite.
- **Operational decisions:** Monitor rewrite failures, temporary storage and memory headroom. Understand the chosen fsync and manifest policies, validate restart behavior and retain backup coverage independent of the current AOF. Log compaction preserves the intended recovered state, not necessarily an audit history of every previous business event.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
original: SET x 1; SET x 2; SET x 3; SET x 4; SET y 1
example rewrite: SET x 4; SET y 1
replay both histories: {x:4, y:1}
live writes during a real rewrite require a separate consistent suffix
```

## Try it

1. Press play at the defaults. With Repeated SET writes to x = 4, the Redundant log records reading is 3.
2. Write x only once before writing y. With Repeated SET writes to x = 1, the Redundant log records reading is 0.
3. Overwrite x eight times before writing y. With Repeated SET writes to x = 8, the Redundant log records reading is 7.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Persistence](https://valkey.io/topics/persistence/)
