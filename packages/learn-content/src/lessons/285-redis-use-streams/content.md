## Overview

Streams retain ordered entries and can track delivery through consumer groups. An entry being delivered does not mean its work completed. Group pending state records responsibility until acknowledgment, enabling recovery policies for stalled consumers.

## How it works

- **Delivery and pending state:** XADD appends an entry, XREADGROUP delivers it through a group and XACK clears its pending reference. A claim can transfer an eligible pending entry to another consumer without acknowledging it or deleting its history. A consumer crash therefore requires explicit decisions about idle time, ownership and replay.
- **Worked example:** A consumer group delivers entry 1-0 to A and records it as pending. XACK removes the pending reference, without deleting the stream entry. After A stalls, an eligible claim transfers responsibility to B but does not acknowledge the entry.
- **Operational decisions:** Create groups at the intended initial position and monitor pending age as well as stream length. Make processing idempotent because an entry may be delivered again around failures. Set retention so trimming does not silently remove data that a slow consumer still expects, and distinguish group acknowledgment from business transaction completion.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
XADD jobs * kind resize file photo-42
XGROUP CREATE jobs workers 0 MKSTREAM
XREADGROUP GROUP workers a COUNT 1 STREAMS jobs >
XPENDING jobs workers
XACK jobs workers 1-0
# Use the actual returned entry ID, not the illustrative 1-0.
```

## Try it

1. Press play at the defaults. With Owner acknowledges the entry = Off, B claims after the idle threshold = Off, the Pending group entries reading is 1.
2. Acknowledge the delivered entry. With Owner acknowledges the entry = On, B claims after the idle threshold = Off, the Pending group entries reading is 0.
3. Claim an unacknowledged entry for consumer B. With Owner acknowledges the entry = Off, B claims after the idle threshold = On, the Pending group entries reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Streams](https://valkey.io/topics/streams-intro/)
