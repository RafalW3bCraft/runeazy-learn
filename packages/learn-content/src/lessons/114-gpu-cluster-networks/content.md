## Overview

In data-parallel training every GPU computes gradients on its own share of the batch, and before anyone can update the weights the GPUs **all-reduce** those gradients: every GPU ends up with their sum. In a cluster that collective runs over two networks: NVLink between the GPUs of one server, and network cards and switches between servers. This lesson trains Megatron-LM's 1.7B-parameter model on H100 servers, each GPU taking 4 sequences of 2,048 tokens a step, and asks how long each step waits for its 3.4 GB of gradients, using the bandwidth arithmetic NVIDIA's NCCL tests use.

## How it works

- **All-reduce:** a ring all-reduce is a reduce-scatter followed by an all-gather. Each element needs n - 1 additions and n copies across n GPUs, so each GPU sends 2(n - 1)/n times the data. With bandwidth B per GPU, it takes at best S x 2(n - 1)/n / B; the NCCL tests call B the bus bandwidth, and compare it with the hardware's peak.
- **Leaving the server:** inside a DGX H100 the 8 GPUs share NVLink, 900 GB/s per GPU counting both directions. Between servers, traffic goes through eight 400 Gb/s network cards, 400 GB/s for the server. The slower of the two sets the bus bandwidth once a job spans servers.
- **Network bandwidth:** the all-reduce's time grows with the gradient size and shrinks with bus bandwidth, and hardly changes with the number of GPUs, because 2(n - 1)/n approaches 2. A slow network between servers turns a 17 ms all-reduce into half a second.
- **Overlap:** PyTorch's DistributedDataParallel groups gradients into buckets and all-reduces each bucket while the backward pass is still computing the rest. Only the part of the all-reduce that outlasts the backward pass delays the step.
- **Stragglers:** a synchronous all-reduce finishes only when every GPU has joined, so the slowest GPU sets the pace for all of them. MegaScale found hosts about 10% slower at the same computation, and machines whose late start held up thousands of GPUs.

## Try it

1. Press play at the defaults: 8 GPUs in one server. **Bus bandwidth** reads 450 GB/s, NVLink's speed each way, and **All-reduce time** reads 13.2 ms against 211.1 ms of compute.
2. Set **GPUs** to 64. **Bus bandwidth** falls to 400 GB/s, the network cards' total, and **All-reduce time** is 16.7 ms.
3. Set **Network per server** to 1 x 100 Gb/s NIC. **All-reduce time** jumps to 535.5 ms and **Scaling efficiency** falls to 28.3%.
4. Set **Overlap with backward** to on. **Waiting on network** falls to 394.8 ms and **Scaling efficiency** rises to 34.8%: the backward pass hides only part of it.
5. Set **Network per server** to 8 x 200 Gb/s NICs. The 33.5 ms all-reduce now fits inside the backward pass: **Waiting on network** reads 0 ms.
6. Set **Straggler** to one GPU 10% slower. **Step time** rises to 232.2 ms for every GPU, and **Scaling efficiency** falls to 90.9%.

## Model limits

The all-reduce time is the bandwidth term only: per-message latency, which matters for small messages and for very large rings, is left out, as are congestion, routing collisions and oversubscribed switches. Between servers the model assumes the traffic is spread evenly over every network card, as NCCL does with several channels. Compute uses 6 floating-point operations per parameter per token at 40% of the H100's 989.5 dense BF16 teraFLOP/s, and the backward pass is two thirds of it. Only data parallelism is modelled; real jobs mix it with tensor and pipeline parallelism.

## Sources

- [NVIDIA nccl-tests: Performance reported by NCCL tests](https://github.com/NVIDIA/nccl-tests/blob/master/doc/PERFORMANCE.md): AllReduce (2(n - 1) data transfers per element; t = S/B x 2(n - 1)/n; bus bandwidth = algbw x 2(n - 1)/n; reflects the hardware bottleneck: NVLink, PCI or network)
- [NVIDIA Collective Communication Library (NCCL) user guide: Overview](https://docs.nvidia.com/deeplearning/nccl/user-guide/docs/overview.html): collectives AllReduce, ReduceScatter, AllGather over NVLink, PCIe and networks
- [NVIDIA DGX H100/H200 User Guide: Introduction to the DGX H100](https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html): 4 NVSwitches, 900 GB/s GPU-to-GPU; 8 ConnectX-7 single-port cards, up to 400 Gb/s each
- [NVIDIA NVLink and NVLink Switch](https://www.nvidia.com/en-us/data-center/nvlink/): fourth-generation NVLink, 900 GB/s per GPU for Hopper; NVLink bandwidth quoted bidirectional
- [PyTorch documentation: Distributed Data Parallel (notes)](https://docs.pytorch.org/docs/2.15/notes/ddp.html): gradients grouped into buckets (bucket_cap_mb); performance comes from overlapping all-reduce with the backward pass
- [Jiang et al., MegaScale: Scaling Large Language Model Training to More Than 10,000 GPUs (ByteDance, Peking University; arXiv 2402.15627)](https://arxiv.org/abs/2402.15627): 1 (stragglers slow the whole job); 3.2 (overlapping communication); 3.6 network topology (Tomahawk 4, 64 x 400 Gbps ports, 1:1); 5 (hosts about 10% slower; late reduce-scatter)
- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): 3.3.1 (400 Gbps between GPUs; 24K-GPU Clos network; 1:7 oversubscription between pods; 16 flows per GPU pair); Table 4 (38 to 43% BF16 MFU); 3.3.4 (one straggler can slow thousands of GPUs)
- [Kaplan et al., Scaling Laws for Neural Language Models (arXiv 2001.08361)](https://arxiv.org/abs/2001.08361): 2.1 (about 6N floating-point operations per training token)
