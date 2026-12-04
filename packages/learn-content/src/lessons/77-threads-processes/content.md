## Overview

A process provides an execution environment and an address space; threads are execution paths inside it. Threads in one process can share heap data while keeping separate stacks. Both processes and threads can run concurrently, and actual parallel execution needs available CPU cores.

## How it works

- **Shared address space:** Threads can access the same heap and globals, which makes communication cheap but creates shared-state hazards. Each thread still has its own stack and register state. Sharing data does not mean sharing one stack, and it does not automatically make every read or write safe.
- **Process isolation:** Separate processes normally have separate virtual address spaces. They can exchange data through pipes, sockets or explicit shared mappings. Copy-on-write and shared executable pages mean the real resident-memory cost is not always a full copy; the lab assumes fully materialized private heaps.
- **Scheduling:** The operating system schedules runnable execution contexts onto cores. More workers do not create more cores, and blocked workers do not consume CPU in the same way as runnable ones. Runtime locks and language execution rules can also constrain how much CPU parallelism threads achieve.
- **Communication cost:** Choose a worker model using isolation, shared-state complexity and communication needs. The memory estimate here is 64 MiB of application heap plus a 2 MiB modeled stack per worker, with a private heap per process. These are teaching constants rather than operating-system defaults.

## Try it

1. Press play at the defaults. With Logical workers = 4, Use separate processes = Off, the Modeled memory reading is 72 MiB.
2. Use separate process address spaces. Four fully materialized process copies use 264 MiB in this model.
3. Use eight threads sharing one heap. The shared 64 MiB heap plus eight 2 MiB stacks uses 80 MiB.

## Model limits

The three visible worker parts summarize the configured worker or processor count. Illustrative memory budget only: fully materialized 64 MiB heap copies and 2 MiB stacks; no copy-on-write, runtime lock, cache, kernel or IPC timing model.

## Sources

- [pthreads(7) — Linux manual page (man-pages 6.19, 2026-02-08)](https://www.man7.org/linux/man-pages/man7/pthreads.7.html): threads share global memory (data and heap) and file descriptors; each has its own stack, thread ID, signal mask and errno
- [fork(2) — Linux manual page (man-pages 6.19)](https://www.man7.org/linux/man-pages/man2/fork.2.html): parent and child run in separate memory spaces; Linux implements fork() with copy-on-write pages
