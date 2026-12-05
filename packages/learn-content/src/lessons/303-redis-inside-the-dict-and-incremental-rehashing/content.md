## Overview

A dictionary resize changes where keys belong in a hash table. Moving every bucket at once can create a large pause, so an incremental design spreads migration across operations. Lookups must remain correct while old and new tables coexist.

## How it works

- **Dual-table lookup:** During the modeled transition, migrated keys live in the larger table and unmigrated keys remain in the old table. A lookup checks the relevant locations in both until migration is complete. The example uses numeric key suffixes as a toy hash so bucket movement can be inspected; it does not implement the Valkey hash function or resize scheduling policy.
- **Worked example:** Eight example keys occupy four old buckets. Migrating one bucket moves its two keys to an eight-bucket table, leaving six in the old table. Lookups search the new location and any unmigrated old location until migration finishes. The example hash is a simple numeric mapping, not the engine hash function.
- **Operational decisions:** Check how reads, writes and deletion interact with rehash progress in the pinned implementation. Incremental work still has cost, and unusual bucket distributions affect it. Memory can temporarily include both table arrays, so a resize is not solely a CPU event. These details describe the Valkey 8.0.0 source structure.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
old table: 4 buckets, keys k0..k7
new table: 8 buckets
migrate old bucket 0: k0 and k4 move
remaining old keys: 6
lookup: new bucket, then any relevant old bucket
```

## Try it

1. Press play at the defaults. With Old buckets migrated = 1, the Keys in old table reading is 6.
2. Migrate two of the four old buckets. With Old buckets migrated = 2, the Keys in old table reading is 4.
3. Finish all four buckets. With Old buckets migrated = 4, the Keys in old table reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/dict.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/dict.c)
