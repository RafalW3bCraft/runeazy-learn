## Overview

TCP delivers a byte stream rather than one complete application command per read. The query buffer can contain a partial frame, several frames or a combination of both. RESP parsing must preserve boundaries before dispatching an operation.

## How it works

- **Frame boundaries:** An RESP2 array of bulk strings declares an argument count and a byte length for each argument. The parser must wait for every declared payload and terminator. The included parser implements only the bounded ASCII array-of-bulk-strings example, so its string indexing must not be mistaken for a complete binary-safe RESP implementation.
- **Worked example:** The RESP2 example is an array containing the INCR command and counter key as bulk strings. Its final CRLF must be present before dispatch. The incremental parser keeps an incomplete frame buffered and emits a command only when every declared bulk length and terminator is available.
- **Operational decisions:** Bound query buffers and validate malformed lengths and framing without executing an incomplete command. Test fragmentation at every byte boundary and several commands arriving together. Production protocol handling includes additional request forms and RESP versions; byte lengths, embedded zeros and client limits remain important beyond this small example.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
*2
$4
INCR
$7
counter

# Displayed escapes stand for CRLF bytes in the transmitted frame.
# The complete ASCII frame has 27 bytes.
```

## Try it

1. Press play at the defaults. With Available ASCII command bytes = 26, the Complete parsed commands reading is 0.
2. Receive the complete command frame. With Available ASCII command bytes = 27, the Complete parsed commands reading is 1.
3. Stop one byte before the final terminator. With Available ASCII command bytes = 26, the Complete parsed commands reading is 0.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Serialization protocol specification](https://valkey.io/topics/protocol/)
