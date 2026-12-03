## Overview

Serving a language model costs GPU time, and how much depends on how many requests each GPU can work on at once. While it generates, each request keeps a **KV cache**, the stored keys and values of every token so far, in GPU memory. In 2023 UC Berkeley researchers showed that serving systems which reserved memory for each request's maximum length used only 20% to 38% of it for real tokens. Their system, **vLLM**, hands out memory in small blocks as needed. This lesson uses their figures to show how that changes the number of GPUs needed.

## How it works

- **Memory per token:** for OPT-13B each token's KV cache takes 800 KB: keys and values, 5,120 numbers each, for 40 layers, at 2 bytes. A 2,048-token request can need 1.6 GB.
- **What fits on a GPU:** an A100 with 40 GB holds the model's 26 GB of parameters and 12 GB for KV cache, about 15,700 token slots shared by all running requests.
- **Reserving the maximum:** if every request reserves 2,048 slots up front, only 7 fit, however short they turn out. Most reserved memory is never used.
- **Paged memory:** vLLM's PagedAttention gives each request 16-token blocks as it grows, like pages of virtual memory, so a request only holds about what it uses.
- **Workload shape:** request lengths decide how many fit. ShareGPT conversations average 161 input and 338 output tokens; Alpaca instructions 19 and 58.
- **From capacity to cost:** more requests per GPU means fewer GPUs for the same load. vLLM measured 2 to 4 times the throughput of earlier systems at the same latency.

## Try it

1. Press play at the defaults: memory reserved for 2,048 tokens, ShareGPT conversations, 1,000 requests at once. **GPUs needed** reads 143.
2. Set **KV memory** to Paged, 16-token blocks. **GPUs needed** falls to 34.
3. Set **Workload** to Alpaca instructions. **GPUs needed** falls to 6.
4. Set **KV memory** to Reserve 2,048 tokens each. **GPUs needed** is back to 143, with **KV memory used** at 4%.
5. Set **Requests at once** to 100. **GPUs needed** reads 15.
6. Set **KV memory** to Paged, 16-token blocks. **GPUs needed** falls to 1.

## Model limits

This is a memory-only estimate: it fits requests of average length into the KV slots and ignores compute limits, prompt processing and the spread of lengths, so real savings are smaller. The paper measured 2 to 4 times the throughput, not the larger memory ratio. It covers one model, OPT-13B, on one A100 40GB.

## Sources

- [Kwon et al., Efficient Memory Management for Large Language Model Serving with PagedAttention (arXiv 2309.06180)](https://arxiv.org/abs/2309.06180): OPT-13B KV cache 800 KB per token, 2 x 5120 x 40 x 2 bytes; up to 2,048 tokens, 1.6 GB per request; A100 40GB: 26 GB parameters, 12 GB KV cache, 15.7K slots; existing systems use 20.4% to 38.2% of KV cache memory for token states, vLLM 96.3% (Figure 2); PagedAttention inspired by virtual memory and paging; default block size 16; ShareGPT mean input 161.31 and output 337.99 tokens, Alpaca 19.31 and 58.45; 2 to 4 times throughput at the same latency compared with FasterTransformer and Orca
