## Overview

An increment can be several steps: read a value, add one and write it back. Two threads can interleave those steps and overwrite one another. This lesson executes an explicit schedule so the lost update is visible instead of depending on the host machine to produce a rare race.

## How it works

- **Read modify write:** In the unsafe schedule A reads zero, B reads zero, A stores one and B stores one. Both operations returned successfully but the final counter is one rather than two. The stale local copies explain why a fast individual write does not make the whole increment atomic.
- **Mutual exclusion:** A mutex grants one owner access to the critical section at a time. Protect the entire read-modify-write sequence, not merely the final assignment. The protected schedule lets A finish before B reads, so B sees one and stores two without losing either operation.
- **Contention:** Serializing access protects the invariant but can reduce throughput when many threads need the same lock. Keep critical sections small and avoid slow I/O while holding a lock. This demo models correctness of the schedule, not lock implementation cost or production throughput.
- **Deadlock and alternatives:** Multiple locks can deadlock when threads acquire them in conflicting orders. A consistent order is one defense; atomic read-modify-write can protect a simple counter. Language memory models still apply, and an unsynchronized C or C++ data race is undefined behavior, not a guaranteed trace.

## Try it

1. Press play at the defaults. With Protect the whole increment = Off, the Lost increments reading is 1.
2. Protect the full read-modify-write sequence. Mutual exclusion preserves both increments and the counter reaches two.
3. Remove the lock and repeat the overlap. Both threads read zero before writing one and an increment is lost.

## Model limits

Two logical operations under a chosen interleaving. This is a language-neutral schedule model, not an execution of undefined C++ code or a lock performance benchmark.

## Sources

- [Mutex Variables Overview (LLNL HPC Tutorials)](https://hpc-tutorials.llnl.gov/posix/mutex_variables/): mutex means mutual exclusion, only one thread can own a mutex at a time, race example where two deposits read the same balance and one is lost
- [Multi-threaded executions and data races (cppreference)](https://en.cppreference.com/w/cpp/language/multithread): definition of a data race in C++; a data race makes the behavior undefined
