## Overview

SIMD applies one operation to several data elements. GPU SIMT exposes individual threads while executing them in groups such as NVIDIA warps. The lesson uses a 32-lane warp to show useful work versus issued lane slots; SIMD and SIMT are related ideas rather than identical programming models.

## How it works

- **Lane groups:** A warp groups 32 CUDA threads for execution. Mapping adjacent data elements to neighboring lanes makes regular work easy to express. The three visible lane groups on the stage summarize a logical warp; they do not depict three physical cores or a complete GPU architecture.
- **Branch divergence:** When lanes take different branches, the machine must execute the required paths with masks selecting the participating lanes. The model assumes disjoint equal-cost paths and no overlap, so two paths consume twice the issued lane slots. Real architectures and branch costs can differ.
- **Memory access:** Neighboring lanes accessing neighboring addresses can use memory bandwidth more effectively than scattered accesses. Coalescing and cache behavior matter as much as arithmetic. This demo explains memory access patterns but does not turn a lane-utilization estimate into a measured bandwidth or runtime.
- **Occupancy and utilization:** Occupancy concerns resident active warps relative to a hardware limit; lane utilization concerns useful lanes during execution. They are not interchangeable, and high occupancy does not guarantee high performance. The displayed value is useful lanes divided by 32 times the modeled path count.

## Try it

1. Press play at the defaults. With Active lanes in a 32-lane warp = 32, Disjoint equal-cost branch paths = 1, the Lane utilization reading is 100 %.
2. Use two disjoint equal-cost branch paths. Executing both branch paths halves useful lane utilization in this model.
3. Leave only eight lanes active on one path. Eight useful lanes out of 32 give 25 percent utilization.

## Model limits

One logical 32-lane warp with equal-cost disjoint paths. No occupancy, instruction timing, register pressure, cache behavior or complete GPU architecture is simulated.

## Sources

- [1.2. Programming Model — CUDA Programming Guide (v13.5, last updated Oct 31, 2026)](https://docs.nvidia.com/cuda/cuda-programming-guide/01-introduction/programming-model.html): warps of 32 threads, SIMT execution, threads off the active branch masked (warp divergence), utilization highest when a warp follows one path
- [CUDA C++ Best Practices Guide (v13.5)](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/index.html): global memory accesses of a warp coalesced into as few transactions as possible; occupancy is active warps per multiprocessor over the maximum; higher occupancy does not always mean higher performance
