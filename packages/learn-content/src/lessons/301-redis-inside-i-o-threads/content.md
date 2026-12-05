## Overview

I/O helpers can distribute socket-related work while command semantics still depend on the engine execution design. Threading changed across Redis and Valkey releases, so a claim that every part always uses one thread is too broad. This lesson isolates I/O parallelism from command execution.

## How it works

- **I/O and command phases:** The example assigns eight socket operations across helper capacity, then runs eight commands serially. Its phases do not overlap, making the remaining command cost explicit. It is not a cycle-accurate model of the Valkey 8 I/O implementation and does not claim that adding helpers parallelizes every command or script.
- **Worked example:** Eight socket operations cost two milliseconds each and eight commands cost one millisecond each. One helper takes sixteen plus eight milliseconds. Four helpers reduce the modeled I/O phase to four milliseconds, but command work still contributes eight; three-millisecond commands raise that phase to twenty-four.
- **Operational decisions:** Measure CPU usage and latency under the target engine version, connection count and command mix. Avoid increasing helper counts without available CPU or evidence of an I/O bottleneck. Check how transport, parsing, command execution and replies are assigned in the pinned source before transferring assumptions between versions.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
example sockets: 8
I/O cost: 2ms each
helpers=1: I/O 16ms + command phase 8ms = 24ms
helpers=4: I/O 4ms + command phase 8ms = 12ms
```

## Try it

1. Press play at the defaults. With Illustrated I/O helpers = 1, Serial command execution time = 1 ms, the Modeled batch ms reading is 24.
2. Use four I/O helpers. With Illustrated I/O helpers = 4, Serial command execution time = 1 ms, the Modeled batch ms reading is 12.
3. Keep four helpers but spend three milliseconds per command. With Illustrated I/O helpers = 4, Serial command execution time = 3 ms, the Modeled batch ms reading is 28.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/io_threads.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/io_threads.c)
