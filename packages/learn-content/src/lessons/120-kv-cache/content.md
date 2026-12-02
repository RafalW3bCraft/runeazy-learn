## Overview

A language model writes one token at a time, and every new token attends to all the tokens before it. Recomputing their keys and values at every step would repeat the same work, so the engine keeps them in GPU memory: the **KV cache**. It grows by one token's worth of keys and values for every token a request reads or writes, and it stays until the request ends. That makes it the memory that decides how many requests a GPU can serve at once. This lesson computes its size exactly for one model shape, Mistral 7B's, and then fills a 20 GiB cache with a stream of requests two ways: reserving room for the longest sequence allowed, and handing out small blocks as tokens arrive. The request lengths are an illustrative mix, from 90 to 2,000 tokens.

## How it works

- **Bytes per token:** every layer stores a key vector and a value vector for every key-value head: 2 x layers x kv heads x head dim x bytes per number. The PagedAttention paper's example, OPT-13B, needs about 800 KB per token (2 x 5,120 x 40 layers x 2 bytes), so a 2,048-token request can take 1.6 GB. Mistral 7B, with 32 layers, 8 kv heads of dimension 128 and fp16 numbers, needs 128 KiB a token, and an average request here about 83 MiB.
- **Reserving for the longest:** earlier serving systems gave each request one contiguous region sized for the longest sequence it might reach, because its reply length is unknown. A short request then leaves most of its region empty. PagedAttention's profiling found that only 20.4% to 38.2% of KV cache memory held real token states in those systems. Reserving 2,048 tokens here puts 32.4% of the memory to use and fits 80 requests in 20 GiB.
- **Paging in blocks:** vLLM splits the cache into fixed blocks, 16 tokens by default, and maps each request's logical blocks to any free physical blocks through a block table, as an operating system pages memory. A request takes a new block only when its last one is full, so at most one partly filled block per request is wasted. The same 20 GiB then holds 243 requests with 98.9% of it in use. When memory runs out anyway, vLLM preempts the most recently arrived request and later recomputes or swaps its cache. More requests in memory also means more to read: every decode step reads the whole cache of every running request.
- **Fewer KV heads:** grouped-query attention lets several query heads share one key-value head. Mistral 7B uses 8 kv heads for its 32 query heads, a quarter of the cache that multi-head attention would need; multi-query attention keeps only 1. The GQA paper reports quality close to multi-head attention with speed close to multi-query.
- **Fewer bytes per number:** storing keys and values in fp8 instead of fp16 halves the cache. vLLM offers it as kv_cache_dtype="fp8", with scales either left at 1.0 or calibrated on a dataset for accuracy.

## Try it

1. Press play at the defaults: reserve the longest allowed, 8 kv heads, fp16, longest allowed 2,048 tokens, 20 GiB. **Per token** reads 128 KiB, **Requests that fit** 80, and **Memory holding K, V** 32.4%.
2. Set **Allocation** to 16-token blocks, as needed. **Requests that fit** rises to 243, **Memory holding K, V** to 98.9%, and **Memory wasted** falls from 13.51 GiB to 0.23 GiB.
3. Keep blocks and set **KV heads** to 32: multi-head. **Per token** reads 512 KiB and **Requests that fit** falls to 62.
4. Set **KV heads** to 1: multi-query. **Per token** reads 16 KiB and **Requests that fit** reaches 1951: memory would no longer limit the batch.
5. Set **KV heads** back to 8 and **Cache precision** to fp8. **Per token** reads 64 KiB and **Requests that fit** doubles to 488.
6. Set **Cache precision** back to fp16, **Allocation** to reserve, and **Longest allowed** to 8192. **Requests that fit** falls to 20 and **Memory holding K, V** to 8.2%: a longer limit costs every request.

## Model limits

The size arithmetic is exact for the stated shape. Everything else is simplified: requests are counted at their full length, as if all were at their longest at once; there is no queueing, preemption, prefix sharing, sliding window or compute limit on the batch; and the 20 GiB is a chosen figure, not what remains on a particular GPU after the weights. Real request lengths come from the workload, so measure them.

## Sources

- [Kwon et al., Efficient Memory Management for Large Language Model Serving with PagedAttention (SOSP 2023; arXiv 2309.06180)](https://arxiv.org/abs/2309.06180): abstract; 1 Introduction (20.4% to 38.2% of KV cache memory used in existing systems); 3 Memory Challenges in LLM Serving (800 KB per token for OPT-13B, 1.6 GB per request); 3.1 Memory Management in Existing Systems; 4.3 (no reservation for the maximum length); 4.4 (copy-on-write); 4.5 Scheduling and Preemption; 7.2 Impact of Block Size (default 16)
- [Ainslie et al., GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints (EMNLP 2023; arXiv 2305.13245)](https://arxiv.org/abs/2305.13245): abstract
- [Jiang et al., Mistral 7B (arXiv 2310.06825)](https://arxiv.org/abs/2310.06825): 2 Architectural details, Table 1 (32 layers, head_dim 128, 32 heads, 8 kv heads); Rolling Buffer Cache
- [vLLM documentation: Quantized KV Cache](https://docs.vllm.ai/en/latest/features/quantization/quantized_kvcache.html): FP8 KV Cache Overview; Scale Calibration Approaches
- [vLLM documentation: Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization.html): Preemption (RECOMPUTE by default in V1)
