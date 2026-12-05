## Overview

A reconnecting replica may catch up from retained replication history instead of receiving a full dataset. Whether that works depends on both the requested offset and the replication identity. A numeric offset alone does not prove that two histories match.

## How it works

- **History and byte ranges:** The backlog retains a finite suffix of a replication stream. A replica with matching history can request bytes after its last applied offset when that suffix still exists. The example models one history identity and one retained range; the real protocol can also retain secondary identity information across transitions.
- **Worked example:** The primary offset is one hundred and the retained backlog spans bytes sixty-one through one hundred. A replica at seventy can request the next thirty bytes. A replica at fifty needs discarded bytes, while a mismatched history identity cannot use this suffix even if its numeric offset appears in range.
- **Operational decisions:** Size and observe the backlog according to write volume and expected disconnect duration. Monitor offsets, link state and full resynchronizations. A larger backlog helps only when the required history and identity relationship remain valid; it does not turn asynchronous replication into a guarantee against acknowledged-write loss.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
primary offset: 100
retained bytes: 61..100
replica offset 70: request 71..100, partial sync possible
replica offset 50: bytes 51..60 missing, full sync required
wrong replication identity: offset range alone is insufficient
```

## Try it

1. Press play at the defaults. With Replica last applied byte offset = 70, Replication history identity matches = On, the Full sync required reading is 0.
2. Reconnect from offset fifty, beyond retained history. With Replica last applied byte offset = 50, Replication history identity matches = On, the Full sync required reading is 1.
3. Reconnect at seventy with another history identity. With Replica last applied byte offset = 70, Replication history identity matches = Off, the Full sync required reading is 1.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Replication](https://valkey.io/topics/replication/)
