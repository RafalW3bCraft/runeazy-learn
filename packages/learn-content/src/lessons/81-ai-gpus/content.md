## Overview

Neural network layers often contain matrix multiplications with many independent output elements. GPUs can execute this regular work across many execution units while reusing data. They do not make every AI operation fast: memory movement, shapes, precision and batch size can dominate.

## How it works

- **Matrix work:** For C = A times B, each output entry accumulates products along a shared dimension. Many output entries can be computed in parallel. Specialized matrix instructions can accelerate suitable operations, but supported shapes and precisions matter; the lab is an arithmetic cost model, not a CUDA kernel.
- **Tiling and reuse:** A tile loads a small region of input data and reuses it across several multiply-accumulate operations. Reuse increases arithmetic work per byte moved. The faster-path switch assumes compute time drops from four to one millisecond per item; those constants are illustrative rather than hardware measurements.
- **Batching:** A larger batch can spread fixed transfer and launch cost over more items. In this model throughput is batch size divided by transfer time plus per-item compute time. Better aggregate throughput does not automatically mean lower waiting time for the first request in a batch.
- **Throughput and latency:** Measure both completion rate and end-to-end response time. A production service must include queueing, batch formation, data transfer and model memory limits. The lab deliberately omits those effects so you can isolate amortization; it does not claim that batches can grow without bound.

## Try it

1. Press play at the defaults. With Batch size = 1, Transfer and launch cost = 20 ms, Reuse tiles in faster compute path = Off, the Modeled throughput reading is 41.67 items/s.
2. Increase the batch to eight items. Amortizing the fixed transfer cost raises throughput to about 154 items per second.
3. Reuse tiles with the same batch size. The assumed faster compute path raises throughput to about 286 items per second.

## Model limits

Illustrative costs of 4 ms or 1 ms per item plus a fixed launch/transfer cost. No hardware benchmark, model execution, queueing or device-memory limit is represented.

## Sources

- [Matrix Multiplication Background User's Guide (NVIDIA Docs, last updated Feb 1, 2023)](https://docs.nvidia.com/deeplearning/performance/dl-performance-matrix-multiplication/index.html): GEMMs underlie fully-connected, recurrent and convolutional layers; 2*M*N*K FLOPs; arithmetic intensity decides math- or memory-limited; Tensor Core alignment of M, N, K; thread blocks compute output tiles and larger tiles reuse more data
