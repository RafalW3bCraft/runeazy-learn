## Overview

A large language model answers in two phases. **Prefill** runs the whole prompt through the model at once and produces the first token. **Decode** then produces one token at a time, each step reading everything the request has seen so far from the **KV cache**. An inference engine runs in steps, and in each step it can prefill some requests while decoding others, so how it groups requests decides what users feel: the wait for the first token, the pace of the rest, and how many tokens the GPU turns out in total. This lesson's engine is a teaching model with illustrative timings: a step costs 6 ms, plus 0.03 ms per prompt token prefilled, plus 0.25 ms per request decoded. The workload is stated with every number: 24 requests, 128 output tokens each.

## How it works

- **Prefill and decode:** prefill processes all of a prompt's tokens in one step and yields the first output token; in this model a 512-token prompt makes a step 15.4 ms longer. Decode adds one token per request per step, and every step pays the fixed 6 ms, so a decoding request gets a token about every 8 ms when 8 requests share the steps.
- **Batching between steps:** continuous batching, which the Orca paper calls iteration-level scheduling, lets the scheduler admit a waiting request between any two steps and release a finished one at once. Static batching runs a batch until every request in it has finished, so a request that arrives just after a batch starts waits for the whole batch.
- **The KV cache limits the batch:** every running request keeps its keys and values in GPU memory, and the cache grows with the prompt and the output. Here a request reserves blocks of 16 tokens for its prompt plus all 128 output tokens: 40 blocks at 512 tokens, so 512 blocks hold 12 requests. Real engines such as vLLM allocate blocks as tokens are produced and can preempt a request when memory runs out; this model reserves up front.
- **TTFT, inter-token latency and throughput:** time to first token (TTFT) runs from a request's arrival to its first token, so it includes time in the queue and the prefill. Inter-token latency (ITL) is the gap between later tokens. Output tokens per second counts every request's tokens over the run. Each depends on the workload, so state it: arrival rate, prompt and output lengths, batch limit.
- **Prefill interrupts decode:** a step that prefills a long prompt makes every request decoding in that step wait for it. With 2,048-token prompts one step takes 69.2 ms, so a user mid-reply sees a pause. Engines limit this by splitting long prefills into chunks or by running prefill and decode on separate GPUs.

## Try it

1. Press play at the defaults: continuous batching, 8 requests a second, 512-token prompts, batch 8, 512 KV blocks. **TTFT mean** reads 142.7 ms and **TTFT worst** 316.4 ms, **ITL mean** 8.5 ms, **Output tokens / s** 749, and **Peak queue** 3: the batch is full and a few requests wait.
2. Set **Batching** to Static (whole batch). New requests wait for the whole batch to finish: **TTFT worst** jumps to 1301.9 ms and **Output tokens / s** falls to 618. **ITL worst** drops to 8 ms, because no prefill ever lands in the middle of a batch.
3. Set **Batching** back to continuous and **Max batch** to 16. The queue empties: **TTFT worst** falls to 31.5 ms and **Output tokens / s** rises to 801, while **ITL mean** rises a little to 8.9 ms because each step decodes more requests.
4. Set **Max batch** back to 8 and **KV cache** to 160 blocks. Only 4 requests fit: **Requests that fit** and **Largest batch** read 4, and **TTFT worst** climbs to 2305.6 ms although batch slots are free.
5. Set **KV cache** to 2048 and **Prompt length** to 2048. **ITL worst** reads 69.2 ms: a step that prefills one 2,048-token prompt stalls the 7 requests decoding alongside it.

## Model limits

This is a teaching model, not a benchmark. Step times come from a linear formula with illustrative constants; on a real GPU they depend on the model, precision, kernels and hardware, so measure them. One GPU runs every step; there is no tokenization, network, sampling, preemption, chunked prefill or prefix caching. KV blocks are reserved for the whole output at admission. All 24 requests arrive at a steady rate and generate exactly 128 tokens.

## Sources

- [Yu et al., Orca: A Distributed Serving System for Transformer-Based Generative Models (OSDI 2022)](https://www.usenix.org/conference/osdi22/presentation/yu): abstract, iteration-level scheduling
- [Kwon et al., Efficient Memory Management for Large Language Model Serving with PagedAttention (SOSP 2023)](https://arxiv.org/abs/2309.06180): abstract, KV cache size and waste
- [Zhong et al., DistServe (OSDI 2024)](https://arxiv.org/abs/2401.09670): abstract, TTFT, TPOT and prefill-decode interference
- [vLLM documentation: Metrics](https://docs.vllm.ai/en/latest/design/metrics.html): v1 metrics vllm:time_to_first_token_seconds, vllm:inter_token_latency_seconds, vllm:request_time_per_output_token_seconds
- [NVIDIA NIM for LLMs 2.0: benchmarking metrics](https://docs.nvidia.com/nim/benchmarking/llm/latest/metrics.html): TTFT, inter-token latency, tokens per second definitions
