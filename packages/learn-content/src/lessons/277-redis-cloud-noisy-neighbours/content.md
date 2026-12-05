## Overview

One expensive cache command can delay unrelated requests sharing the same command execution queue. Separate tenant processes help establish independent execution boundaries, but they can still compete for host CPU, memory bandwidth and network capacity.

## How it works

- **Mechanism:** The example places a fast command directly behind a slow command. On the same execution queue it waits for the slow command to complete. Enabling independent execution capacity removes this specific queue dependency, without asserting that merely starting another process creates free physical CPU.
- **Worked example:** A fast request arrives immediately behind a slow command on one execution queue. It waits for that command to finish. An independent execution queue with dedicated capacity removes this particular queue wait; sharing the same CPU can still create contention outside the model.
- **Operational decisions:** Inspect slow commands, value sizes, scripts and latency distributions per tenant. Bound risky operations through suitable ACL and service policy, and use host scheduling controls where needed. Separate command execution from socket I/O concurrency when explaining performance; more I/O helpers do not make every command execute concurrently.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
shared-queue: slow(20ms) -> fast(arrives immediately after slow starts)
fast-queue-wait: 20ms
independent-capacity-example: fast-queue-wait=0ms
shared-host-contention: outside this queue-only model
```

## Try it

1. Press play at the defaults. With Slow command execution time = 20 ms, Use independent command execution capacity = Off, the Fast command wait ms reading is 20.
2. Give the fast request independent execution capacity. With Slow command execution time = 20 ms, Use independent command execution capacity = On, the Fast command wait ms reading is 0.
3. Share execution again behind a fifty-millisecond command. With Slow command execution time = 50 ms, Use independent command execution capacity = Off, the Fast command wait ms reading is 50.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Diagnosing latency issues](https://valkey.io/topics/latency/)
