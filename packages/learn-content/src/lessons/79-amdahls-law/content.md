## Overview

A fixed-size job usually has both sequential work and work that can be split. Extra processors accelerate only the parallel portion. Amdahl's law predicts the ideal speedup from the original serial fraction, showing why core count and whole-job speedup are different quantities.

## How it works

- **Runtime decomposition:** Normalize the one-processor runtime to one. If fraction s is serial and the rest scales perfectly across P processors, the new runtime is s + (1 - s) / P. Speedup is the original runtime divided by the new runtime, or one divided by that expression.
- **Serial ceiling:** As processor count grows without bound, the parallel term tends toward zero but the serial term remains. For s greater than zero, the speedup ceiling is 1 / s. A job that is 20 percent serial therefore cannot exceed five times the speed under these assumptions.
- **Efficiency:** Parallel efficiency is speedup divided by processor count. Four processors with 20 percent serial work give 2.5 times speedup and 62.5 percent efficiency. Low efficiency can reflect the fixed serial portion even before communication, contention or scheduling overhead is included.
- **Model boundaries:** The equation assumes a fixed problem size and an unchanged serial fraction, with ideal scaling of the parallel work. Real systems add synchronization and communication costs. Increasing problem size is a different scaling question, so do not apply a fixed-workload ceiling to every growing workload.

## Try it

1. Press play at the defaults. With Parallel processors = 4, Serial fraction = 20%, the Ideal speedup reading is 2.5 x.
2. Increase to eight processors. With 20 percent serial work the ideal speedup is about 3.33 times.
3. Make half the job serial. The serial half limits the eight-processor speedup to about 1.78 times.

## Model limits

The three visible worker parts summarize the configured worker or processor count. Ideal fixed-workload arithmetic; cores are logical processors in the equation, not a hardware emulator. No scheduling, memory-bandwidth or communication overhead is modeled.

## Sources

- [Primary reference](https://hpc.llnl.gov/documentation/tutorials/introduction-parallel-computing-tutorial)
