## Overview

Live data bytes, allocator allocations and resident process memory measure different things. Size classes, partially used pages and other process structures can keep resident memory above the application payload size. That difference is not automatically a memory leak.

## How it works

- **Payload and resident pages:** The invented arena has four sixteen-byte slots in each sixty-four-byte page. Three ten-byte payloads occupy forty-eight allocated bytes, but scattered placement can retain two pages. Packing them needs one page in this example. These page and size-class values deliberately do not describe the actual jemalloc configuration or operating-system page size.
- **Worked example:** The toy allocator has four sixteen-byte slots per sixty-four-byte page. Three ten-byte values scattered into slots zero, four and five keep two pages resident. Packing them into slots zero, one and two needs one page; five values need two. These are invented arena sizes, not a jemalloc or RSS measurement.
- **Operational decisions:** Compare used_memory, allocator statistics and RSS with the same observation window. Include client buffers, persistence children and release behavior before diagnosing a leak or forcing defragmentation. Not every allocator page can be compacted or returned immediately, and production defragmentation has its own cost and support requirements.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
live payload: 3 * 10 = 30 bytes
allocated slots: 3 * 16 = 48 bytes
scattered slots: [0,4,5] -> two 64-byte pages
packed slots: [0,1,2] -> one 64-byte page
all sizes are illustrative
```

## Try it

1. Press play at the defaults. With Live ten-byte values = 3, Pack live allocations into early slots = Off, the Resident arena bytes reading is 128.
2. Pack the three allocations into one arena page. With Live ten-byte values = 3, Pack live allocations into early slots = On, the Resident arena bytes reading is 64.
3. Pack five live allocations. With Live ten-byte values = 5, Pack live allocations into early slots = On, the Resident arena bytes reading is 128.

## Version scope

The source examples describe Valkey 8.0.0 where a source file is linked. Newer engine releases can change internal representations and execution paths.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Memory optimization](https://valkey.io/topics/memory-optimization/)
