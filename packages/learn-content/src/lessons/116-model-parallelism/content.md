## Overview

Training a model keeps far more than its weights in GPU memory. With mixed-precision Adam, the ZeRO paper counts 16 bytes per parameter: fp16 weights and gradients, and an fp32 copy of the weights with two optimizer statistics. A 7.5B-parameter model therefore needs 120 GB before any activations, more than an 80 GB GPU holds. **Parallelism** splits a training step over several GPUs. This lesson takes three model shapes from Megatron-LM's Table 1 and a batch of 16 sequences of 2,048 tokens, and works out, for four ways of splitting, how much each GPU must hold, how much it must send every step, and how long it sits idle.

## How it works

- **Memory per parameter:** mixed-precision training with Adam keeps fp16 weights (2 bytes) and gradients (2 bytes) plus fp32 weights, momentum and variance (12 bytes): 16 bytes a parameter. ZeRO's example is GPT-2's 1.5B parameters, 24 GB of model states against 3 GB of fp16 weights.
- **Data parallelism:** every GPU holds a full copy of the model, takes a share of the batch, and the GPUs average their gradients with an all-reduce before each update. PyTorch recommends it, as DistributedDataParallel, when the model fits on one GPU. It adds GPUs, not memory: a 7.5B model needs 120 GB on each of them.
- **Sharding the states:** ZeRO, and PyTorch's FullyShardedDataParallel, split the weights, gradients and optimizer states across the data-parallel GPUs, gathering each layer's weights only while it runs. Memory per GPU falls to 16 bytes x parameters / N, for 1.5 times the communication of data parallelism.
- **Tensor parallelism:** Megatron-LM splits each layer's weight matrices across GPUs, the first matrix of a block by columns and the second by rows, so each GPU computes part of every layer. The partial results are combined with two all-reduces in the forward pass and two in the backward pass of every layer. That traffic is large and frequent, so Megatron keeps tensor parallelism inside one server, on NVLink.
- **Pipeline parallelism:** the layers are split into consecutive stages on different GPUs, and activations pass from stage to stage. A batch is cut into m microbatches so stages can work at once, but at the start and end of each step some stages wait: with p stages the idle share is (p - 1) / (m + p - 1), which Megatron writes as a bubble of (p - 1) / m of the ideal time.

## Try it

1. Press play at the defaults: data parallel, 1 GPU, the 1.7B model. **Model states per GPU** reads 27.2 GB and **Fits in 80 GB** reads yes.
2. Set **Model** to 7.5B parameters. **Model states per GPU** reads 120 GB and **Fits in 80 GB** reads no: the GPU runs out of memory.
3. Set **GPUs** to 8. **Model states per GPU** is still 120 GB, and **Sent per GPU per step** is 26.3 GB of gradients.
4. Set **Strategy** to fully sharded. **Model states per GPU** falls to 15 GB and **Sent per GPU per step** rises to 39.4 GB.
5. Set **Strategy** to tensor parallel. **Model states per GPU** stays 15 GB, but **Sent per GPU per step** reaches 67.6 GB, four all-reduces in every layer.
6. Set **Strategy** to pipeline parallel and **GPUs** to 4. **Model states per GPU** reads 30 GB, **Sent per GPU per step** only 0.5 GB, and **Pipeline idle** 75%. Then set **Microbatches** to 16: **Pipeline idle** falls to 15.8%.

## Model limits

Only model states are counted: activations, which grow with batch and sequence length, temporary buffers and fragmentation are left out, so real runs need more memory than shown. Communication is counted in bytes sent per GPU, assuming each all-reduce is a reduce-scatter and an all-gather that each send (N - 1) / N of the data; time depends on the links, which are not modelled. The pipeline uses GPipe's schedule with equal stages. Real systems overlap communication with computation and combine strategies.

## Sources

- [Rajbhandari et al., ZeRO: Memory Optimizations Toward Training Trillion Parameter Models (arXiv 1910.02054)](https://arxiv.org/abs/1910.02054): 1 Introduction, Figure 1 (7.5B model: 120 GB per GPU; 31.4, 16.6 and 1.9 GB on 64 GPUs); 3.1 Model States (2 + 2 + 12 = 16 bytes per parameter; GPT-2 1.5B, 24 GB); 7 Communication Analysis (all-reduce as reduce-scatter plus all-gather; sharded parameters cost 1.5 times)
- [Shoeybi et al., Megatron-LM: Training Multi-Billion Parameter Language Models Using Model Parallelism (arXiv 1909.08053)](https://arxiv.org/abs/1909.08053): 3 Model Parallel Transformers (column and row splits; two all-reduces forward and two backward per layer)
- [Narayanan et al., Efficient Large-Scale Language Model Training on GPU Clusters Using Megatron-LM (SC 2021; arXiv 2104.04473)](https://arxiv.org/abs/2104.04473): 2.2 Pipeline Model Parallelism (bubble (p - 1) / m; interleaved schedule (1 / v)(p - 1) / m); 3 Takeaways 1 and 2; Table 1 (model shapes; 1T parameters on 3,072 GPUs at 502 petaFLOP/s, 52% of peak)
- [Huang et al., GPipe: Efficient Training of Giant Neural Networks using Pipeline Parallelism (arXiv 1811.06965)](https://arxiv.org/abs/1811.06965): 2.3 Performance Optimization (bubble overhead negligible when M is at least 4 x K)
- [PyTorch documentation: Distributed and Parallel Training Tutorials, overview](https://docs.pytorch.org/tutorials/beginner/dist_overview.html): Applying Parallelism To Scale Your Model (DDP when the model fits; FSDP2 when it does not; TP and PP beyond)
- [NVIDIA Collective Communication Library (NCCL) user guide: Overview](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/overview.html): collective operations AllReduce, AllGather, ReduceScatter
