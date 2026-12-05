## Overview

Small aggregate values can use compact representations instead of a separately allocated object and pointer structure for every entry. listpack stores a sequence of encoded entries, while intset stores an ordered integer-only collection. They have different layouts and conversion rules.

## How it works

- **Compact entry encoding:** The listpack example counts a six-byte header, a one-byte end marker and entry encodings with their back-length fields. The selected small integer, 32-bit integer and ten-byte string all have one-byte back-lengths. intset instead stores its integer encoding width and count before the integer array; it is not a listpack containing integers.
- **Worked example:** A listpack has a six-byte header and one-byte end marker. In this small example, an integer entry plus its back-length uses two bytes, a 32-bit integer uses six, and a ten-byte string uses twelve. Four entries therefore need fifteen, thirty-one or fifty-five bytes; intset uses a different format.
- **Operational decisions:** Inspect OBJECT ENCODING in a disposable instance and verify thresholds for the exact engine version. A new value or cardinality change can trigger a representation conversion. Compact storage trades memory against traversal and update costs, and these example byte counts exclude object headers, allocator size classes and dictionary references.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
OBJECT ENCODING small:set
OBJECT ENCODING small:hash
listpack example: header(6) + entries + EOF(1)
small integer entry plus back-length: 2 bytes
intset: separate integer-array representation
```

## Try it

1. Press play at the defaults. With Listpack entry example = One-byte integer, Entries = 4, the Listpack example bytes reading is 15.
2. Use four 32-bit integer entries. With Listpack entry example = 32-bit integer, Entries = 4, the Listpack example bytes reading is 31.
3. Use four ten-byte strings. With Listpack entry example = Ten-byte string, Entries = 4, the Listpack example bytes reading is 55.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/listpack.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/listpack.c)
