## Overview

RDB records a point-in-time dataset while AOF records a recoverable sequence of changes under its write and synchronization policy. Either can lose work that was acknowledged after its durable boundary. Persistence choices should follow a tested recovery requirement.

## How it works

- **Durable recovery prefix:** A crash can recover only the usable durable history in the selected files. When both persistence mechanisms are enabled, the AOF path is normally preferred on restart because it is expected to contain the more complete history. The example compares explicit durable prefixes and does not simulate filesystem caches or real fsync timing.
- **Worked example:** The live workload acknowledged writes one through six. The RDB snapshot contains two and the durable AOF prefix contains five. Selecting RDB recovers two; selecting AOF or both prefers the modeled AOF history. A durable prefix of six permits all six in this crash example.
- **Operational decisions:** Test restart and restore, inspect persistence errors and keep independent backup copies where needed. Understand the chosen appendfsync policy and the memory and I/O cost of snapshots or rewrites. Do not equate a replica with a backup against a replicated logical deletion or promise no data loss from one persistence toggle.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
INFO persistence
CONFIG GET save
CONFIG GET appendonly
CONFIG GET appendfsync
# Restore and validate a disposable copy under the intended policy.
```

## Try it

1. Press play at the defaults. With Available persistence mode = RDB, Durable AOF through write = 5, the Recovered write prefix reading is 2.
2. Recover using the available AOF. With Available persistence mode = AOF, Durable AOF through write = 5, the Recovered write prefix reading is 5.
3. Use both files with AOF durable through six. With Available persistence mode = RDB and AOF, Durable AOF through write = 6, the Recovered write prefix reading is 6.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Persistence](https://valkey.io/topics/persistence/)
