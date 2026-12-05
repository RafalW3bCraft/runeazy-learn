## Overview

The event loop coordinates ready descriptors and timed work without assigning one application thread to every connection. Efficient readiness handling does not mean every callback finishes quickly. A long command can delay other callbacks and timers that share its execution path.

## How it works

- **File events and due timers:** The version-pinned ae implementation polls for file events, runs the corresponding callbacks and handles time events according to its loop flags. The teaching example intentionally uses one ready batch followed by timers. It shows a timer becoming late while the queued callbacks still execute successfully.
- **Worked example:** The teaching loop processes a ready file-event batch consisting of one ten-millisecond callback and one one-millisecond callback, then timers. A timer due at five is handled at eleven, six milliseconds late. A shorter batch can finish before the timer deadline.
- **Operational decisions:** Separate time spent waiting for readiness from time spent inside a callback. Diagnose expensive command execution, scripts and large values rather than assuming a late timer proves network failure. The source reference is Valkey 8.0.0; later versions and threading configurations can change the surrounding I/O path.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
ready file events -> callbacks -> due time events
example callbacks: slow=10ms, fast=1ms
timer due: t=5ms
timer handled: t=11ms
late by: 6ms
```

## Try it

1. Press play at the defaults. With Slow ready callback = 10 ms, the Timer lateness ms reading is 6.
2. Reduce the slow callback to two milliseconds. With Slow ready callback = 2 ms, the Timer lateness ms reading is 0.
3. Use a twenty-millisecond callback. With Slow ready callback = 20 ms, the Timer lateness ms reading is 16.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey 8.0.0 source: src/ae.c](https://raw.githubusercontent.com/valkey-io/valkey/8.0.0/src/ae.c)
