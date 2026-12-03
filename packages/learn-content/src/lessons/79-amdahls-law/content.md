## Overview

A job usually has a part that must run step by step on one processor and a part that can be split across many. Adding processors speeds up only the second. **Amdahl's law** says how much that helps a job of fixed size, and sets a ceiling: if 1% of the work is serial, no number of processors makes it more than 100 times faster. In 1988 **Gustafson** pointed out that people rarely run the same job on a bigger machine: they run a bigger job. Measured that way, Sandia National Laboratories got speedups above 1,000 on 1,024 processors.

## How it works

- **Serial and parallel parts:** split one processor's run time into a serial part s and a parallel part p = 1 - s. Only p can be shared out.
- **Fixed-size speedup:** on N processors the run takes s + p / N, so speedup is 1 / (s + p / N). With 1% serial on 1,024 processors that is about 91 times.
- **The ceiling:** as N grows, p / N shrinks towards zero but s stays, so speedup can never exceed 1 / s: 100 times at 1% serial, 5 times at 20%.
- **Efficiency:** speedup divided by processors. A job that is 1% serial on 1,024 processors keeps only about 9% of them usefully busy.
- **Scaled speedup:** if the parallel work grows with the machine so the run time stays the same, speedup is N + (1 - N) s, a straight line. Gustafson credits the formula to E. Barsis at Sandia.
- **What Amdahl argued:** his 1967 paper estimated that data-management housekeeping, about 40% of executed instructions, was sequential, limiting throughput to five to seven times a sequential machine's, and argued that sequential speed must keep improving too.

## Try it

1. Press play at the defaults: 1,024 processors, 1% serial work, fixed problem size. **Speedup** reads 91.2.
2. Set **Serial work** to 0.4%. **Speedup** reads 201.1.
3. Set **Problem size** to Grows with processors (Gustafson). **Speedup** reads 1019.9.
4. Set **Serial work** to 5%. **Speedup** reads 972.9.
5. Set **Problem size** to Fixed (Amdahl). **Speedup** falls to 19.6.
6. Set **Processors** to 8. **Speedup** reads 5.9, with **Efficiency** 74%.

## Model limits

Both formulas assume the parallel part splits perfectly, with no communication, synchronisation or load imbalance; real speedups are lower. In the scaled model the serial fraction is measured on the parallel run, as Gustafson defines it, so it is not the same number as Amdahl's s.

## Sources

- [Gustafson, Reevaluating Amdahl's Law (Communications of the ACM, 1988)](https://doi.org/10.1145/42411.42415): Amdahl's law in the form 1 / (s + p / N), maximum 1 / s; Figure 1 for N = 1024 (1024x at 0%, 91x at 1%, 48x at 2%, 24x at 4% serial); Sandia speedups of 1021, 1020 and 1016 on a 1024-processor hypercube for applications with s = 0.4% to 0.8%; problem size scales with processors in practice; scaled speedup s' + p' x N = N + (1 - N) x s', suggested by E. Barsis; parallel portions scaled by 1023.9969, 1023.9965 and 1023.9965
- [Amdahl, Validity of the Single Processor Approach to Achieving Large Scale Computing Capabilities (AFIPS 1967; reprinted IEEE SSCS News 2007)](https://ieeexplore.ieee.org/document/4785615): data management housekeeping about 40% of executed instructions, nearly constant for ten years, sequential in nature; an upper limit on throughput of five to seven times the sequential rate; problem irregularities degrading parallel performance by one-half to one order of magnitude; the paper has no equations
- [Lawrence Livermore National Laboratory, Introduction to Parallel Computing Tutorial](https://hpc.llnl.gov/documentation/tutorials/introduction-parallel-computing-tutorial): speedup = 1 / (P / N + S); examples of fixed-workload speedup
