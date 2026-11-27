## Overview

Profiling answers where a program spends its time and its memory, by sampling what it is doing rather than guessing. On the JVM much of that answer can be garbage collection: every object a request creates must later be collected, and the G1 collector does it in short stop-the-world pauses. How often those pauses come depends on how fast the code allocates and how much heap it has. Here a Spring Boot orders API handles 100 requests on one core, with 40 MB of live data, and Grafana Pyroscope profiles it continuously.

## How it works

- **A profile shows where the time goes:** async-profiler samples thread stacks at a fixed interval, 10 ms by default for CPU, without the safepoint bias of older Java profilers, and can also sample allocations. A flame graph shows each stack as a tower whose width is its share of samples. Pyroscope keeps such profiles continuously, per service and version.
- **Allocation fills the young generation:** new objects go into the young generation. With an 80 MB heap and 40 MB live, four requests of 10 MB fill it, so G1 runs a young collection before every fifth request: 24 pauses in 100 requests. Halve the allocation and there are 12.
- **A pause costs live objects, not garbage:** a young collection copies the objects that are still reachable and reuses the emptied regions. Garbage is never touched, so with few survivors a pause is a few milliseconds, 5 ms here, however much garbage there was. The cost is in how often pauses come.
- **More heap, fewer pauses:** a 200 MB heap leaves room for 16 requests between collections, so 6 pauses instead of 24 and GC falls from 11% to 3% of the time. G1 aims for pauses under `MaxGCPauseMillis`, 200 ms by default, and sizes the young generation itself; you trade memory for fewer pauses.
- **Allocate less where the profile points:** the allocation profile names the code creating the garbage, often serialisation, string building and growing collections. Faster code that allocates the same amount makes GC a larger share: at 2 ms a request it is 38% of the time.

## Try it

1. Press play at the defaults: an 80 MB heap, 10 MB allocated and 10 ms of CPU per request. Every fifth request waits while G1 pauses to clear the heap. **Young GCs** reads 24 and **GC share** 11%.
2. Set **Heap size** to 200 MB. Pauses become rare: sixteen requests fit between them. **Young GCs** reads 6 and **GC share** 3%.
3. Set **Heap size** back to 80 MB and **Allocated per request** to 5 MB. Eight requests fit between pauses. **Young GCs** reads 12 and **Batch time** 1060 ms.
4. Set **Allocated per request** back to 10 MB and **CPU per request** to 2 ms. The requests run five times faster but pause just as often. **GC share** jumps to 38% and **Young GCs** stays at 24.

## Sources

- [async-profiler](https://github.com/async-profiler/async-profiler)
- [Grafana Pyroscope: Java](https://grafana.com/docs/pyroscope/latest/configure-client/language-sdks/java/)
- [Oracle: HotSpot GC Tuning Guide, Garbage-First collector](https://docs.oracle.com/en/java/javase/21/gctuning/garbage-first-g1-garbage-collector1.html)
- [JEP 248: Make G1 the default garbage collector](https://openjdk.org/jeps/248)
- [JEP 158: Unified JVM logging](https://openjdk.org/jeps/158)
