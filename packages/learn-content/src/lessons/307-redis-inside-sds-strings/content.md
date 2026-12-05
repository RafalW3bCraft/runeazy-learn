## Overview

A simple dynamic string stores length and allocation information with a byte buffer. This avoids repeatedly scanning for a terminating zero to learn the payload length and can reserve space for later changes. The payload remains binary-safe even though a compatible terminating byte is also maintained.

## How it works

- **Length and reserved capacity:** Appending compares the required payload length with available capacity. If enough capacity exists, it reuses the allocation and updates length; otherwise it grows the buffer. The example counts a possible growth operation and leaves actual allocation strategy, header type and allocator rounding outside the model.
- **Worked example:** A four-byte payload has eight bytes of reserved payload capacity. Appending five requires a larger buffer, while appending four fits exactly. With sixteen bytes reserved, the five-byte append also fits. The stored payload length is independent of embedded zero bytes and the terminating byte.
- **Operational decisions:** Read the header macros and growth routines in the pinned source to understand representation choices. Do not confuse logical length with allocated size or C string termination. The exact extra capacity after a growth is an implementation policy, so applications should rely on command behavior rather than an assumed doubling rule.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
payload length=4; reserved payload capacity=8
append 4 bytes: length=8, reuse buffer
append 5 bytes: required length=9, grow buffer
embedded zero bytes do not redefine stored payload length
```

## Try it

1. Press play at the defaults. With Appended payload bytes = 5, Reserved payload capacity = 8, the Buffer growth operations reading is 1.
2. Append four bytes to the four-byte payload. With Appended payload bytes = 4, Reserved payload capacity = 8, the Buffer growth operations reading is 0.
3. Reserve sixteen payload bytes before appending five. With Appended payload bytes = 5, Reserved payload capacity = 16, the Buffer growth operations reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/sds.h](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/sds.h)
