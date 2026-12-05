## Overview

A multi-part AOF separates a base representation from incremental history and uses a manifest to select the recoverable file set. Files existing in a directory are not all automatically members of the active history. Publication and cleanup order are part of crash-safe operation.

## How it works

- **Manifest membership:** The example replays only files named by the manifest, in the intended order. An unreferenced orphan that writes a different value must not be appended merely because it looks recent. A missing referenced file makes the illustrated recovery unavailable instead of silently accepting a truncated history.
- **Worked example:** The manifest references a base setting x to one and an increment setting x to two and y to one. An orphan file setting x to ninety-nine is ignored. Replaying it is an injected recovery fault. A missing referenced increment rejects recovery; the displayed zero denotes failure rather than a valid empty restore.
- **Operational decisions:** Study manifest publication, rewrite transitions and restart validation in the pinned Valkey 8 source. Back up the required file set consistently, not just one guessed filename. Avoid editing manifests or selecting orphan files without a tested recovery procedure and a clear understanding of the data boundary.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
manifest: [base, increment]
base: SET x 1
increment: SET x 2; SET y 1
orphan: SET x 99  # not referenced, do not replay
recovered: x=2, y=1
```

## Try it

1. Press play at the defaults. With Inject replay of an unreferenced orphan file = Off, A referenced incremental file is missing = Off, the Recovered x value reading is 2.
2. Incorrectly replay an orphan file after the manifest. With Inject replay of an unreferenced orphan file = On, A referenced incremental file is missing = Off, the Recovered x value reading is 99.
3. Require recovery when a referenced file is missing. With Inject replay of an unreferenced orphan file = Off, A referenced incremental file is missing = On, the Recovered x value reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/aof.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/aof.c)
