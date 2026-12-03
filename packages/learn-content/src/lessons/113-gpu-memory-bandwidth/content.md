## Overview

A GPU kernel does two things: it moves bytes between the GPU's main memory (HBM) and the chip, and it does arithmetic on them. At full speed the first takes bytes / memory bandwidth and the second takes operations / math rate, and whichever is longer sets the kernel's time. NVIDIA's performance guide calls the kernel **memory limited** or **math limited** accordingly. This lesson runs that arithmetic for one linear layer from the guide, 1,024 inputs to 4,096 outputs, on three NVIDIA GPUs at their published peak figures, and shows why batching, smaller weights and tidy access patterns change the answer.

## How it works

- **Bytes and operations:** a linear layer y = xW with a batch of B rows does 2 x B x 1,024 x 4,096 operations and reads the 8 MiB weight matrix once, whatever B is. The ratio of operations to bytes is its **arithmetic intensity**: about 1 operation per byte at a batch of 1 and 315 at a batch of 512, as NVIDIA's guide lists. A ReLU does one operation for every 4 bytes it reads and writes: 0.25.
- **The ops:byte ratio:** a GPU's math rate divided by its memory bandwidth says how many operations it can do in the time it moves one byte. The V100 does 125 fp16 tensor TFLOPS with about 900 GB/s, a ratio of 139; the A100 312 TFLOPS with 2,039 GB/s, 153; the H100 SXM 989 dense TFLOPS (its datasheet lists 1,979 with sparsity) with 3.35 TB/s, 295. A kernel whose intensity is below the ratio is memory limited.
- **Batch size:** the weights are read once per call, so more rows in the batch share the same bytes. On an H100 the layer takes 2.51 µs for 1 token, 2.7 µs for 64 and 4.34 µs for 512: 512 times the work for 1.7 times the time. Only at 512 does it become math limited.
- **Fewer bytes per weight:** when a kernel is memory limited, halving its bytes halves its time. Storing the weights in 8 bits takes the batch-1 layer from 2.51 µs to 1.26 µs. Once it is math limited, smaller weights no longer help.
- **Effective bandwidth:** the CUDA best practices guide measures a kernel by its effective bandwidth, (bytes read + bytes written) / time, and compares it with the theoretical figure. Memory is fetched in 32-byte transactions, so a kernel that reads every other value uses half of each and gets half the effective bandwidth.

## Try it

1. Press play at the defaults: H100 SXM, linear layer, batch of 1 token, fp16 weights. **Kernel time** reads 2.51 µs, **Arithmetic intensity** 1 FLOP/B, and **Limited by** reads memory. **Tensor cores busy** is 0.3%.
2. Set **Batch** to 64 tokens. **Arithmetic intensity** rises to 59.36 FLOP/B and **Achieved TFLOPS** to 198.9, while **Kernel time** only rises to 2.7 µs.
3. Set **Batch** to 512 tokens. **Limited by** reads math, **Kernel time** 4.34 µs, and **Achieved TFLOPS** 989.5, the GPU's peak.
4. Set **Batch** to 256 tokens. The H100 is memory limited again, at 3.29 µs with its tensor cores busy 66%. Then set **GPU** to A100 80GB: **Limited by** reads math and **Kernel time** 6.88 µs.
5. Set **GPU** to H100 SXM, **Batch** to 1 token and **Weight precision** to int8. **Kernel time** halves to 1.26 µs and **Arithmetic intensity** doubles to 2 FLOP/B.
6. Set **Weight precision** to fp16 and **Access pattern** to a stride of 2. **Kernel time** doubles to 5.01 µs and **Effective bandwidth** falls to 1,675 GB/s.

## Model limits

The arithmetic uses peak figures: real kernels reach a fraction of both peaks, and the guide warns that a kernel too small to fill the GPU is limited by latency instead, which this model ignores (a ReLU on one token here would take nanoseconds). Each input and output is assumed to be read or written exactly once, with no caching in L2. The int8 setting stores weights in 8 bits but computes in fp16 at the same math rate. Measure real kernels with a profiler.

## Sources

- [NVIDIA, GPU Performance Background User's Guide](https://docs.nvidia.com/deeplearning/performance/dl-performance-gpu-background/index.html): 2 GPU Architecture Fundamentals (A100: 108 SMs, 2,039 GB/s, 312 FP16 TFLOPS); 3 Understanding Performance (memory limited, math limited, arithmetic intensity, ops:byte ratio; V100 125 TFLOPS, about 900 GB/s, ratio 40 to 139); Table 1 (linear layer 315 and 1 FLOPS/B, ReLU 0.25); 4 DNN Operation Categories
- [NVIDIA, CUDA C++ Best Practices Guide](https://docs.nvidia.com/cuda/cuda-c-best-practices-guide/index.html): 9.2.1 Theoretical Bandwidth Calculation (V100 898 GB/s); 9.2.2 Effective Bandwidth Calculation; 10.2.1 Coalesced Access to Global Memory (offset copy about 790 GB/s; stride of 2, 50% efficiency)
- [NVIDIA H100 Tensor Core GPU product page](https://www.nvidia.com/en-us/data-center/h100/): Product Specifications (H100 SXM: FP16 Tensor Core 1,979 teraFLOPS with sparsity, 80 GB, 3.35 TB/s)
- [Narayanan et al., Efficient Large-Scale Language Model Training on GPU Clusters Using Megatron-LM (SC 2021; arXiv 2104.04473)](https://arxiv.org/abs/2104.04473): 4.2 Computation Optimizations (fused element-wise kernels)
