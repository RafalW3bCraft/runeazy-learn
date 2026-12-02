## Overview

An inference engine runs a model in steps. Each step can prefill the prompts of new requests and produce one more token for every request already decoding, and the fixed cost of a step is shared by everyone in it, so engines batch. How the batch is formed decides how long users wait to start and how evenly their tokens arrive. This lesson takes one workload, 24 requests at 8 a second with replies from 16 to 240 tokens, and runs it through three schedulers: a static batch, a continuous batch, and a continuous batch with chunked prefill. The engine is a teaching model with illustrative timings, the same as in Model serving: a step costs 6 ms, plus 0.03 ms per prompt token prefilled, plus 0.25 ms per request decoded.

## How it works

- **Static batching waits for the longest:** a static batch is formed, run until every request in it has finished, and only then refilled. A request that finishes early leaves its slot empty, and requests that arrive meanwhile queue. Anyscale's 2023 write-up puts it plainly: the GPU stays underutilized until the last sequence in the batch finishes, and the waste grows with the variety of reply lengths. Here, with replies from 16 to 240 tokens, slots hold a request only 45% of the time.
- **Joining between steps:** continuous batching, which the Orca paper (OSDI 2022) calls iteration-level scheduling, decides the batch again before every step. A finished request leaves at once and a waiting one takes its slot at the next step, so slots are in use 73% of the time and the worst first-token wait falls from 3122 ms to 500.8 ms.
- **Generation stalls:** when a new request joins, its prompt is prefilled in the same step as everyone else's next token. Prefill is compute-bound and decode is memory-bound, as the Sarathi-Serve paper puts it, so one long prefill makes a long step: with 2,048-token prompts a step can take 130.4 ms, and every reply in progress pauses for it. Sarathi-Serve calls this a generation stall.
- **Chunked prefill and a token budget:** the engine gives each step a budget of tokens. Decodes are scheduled first, one token each, and the rest of the budget is filled with a chunk of a waiting prompt. A 2,048-token prompt is then prefilled over several short steps, and no reply pauses for long. vLLM schedules this way, with the budget set by max_num_batched_tokens, and turns chunked prefill on by default in its V1 engine.
- **Choosing the budget:** a small budget keeps every step short, so inter-token latency is even, but prompts take more steps to prefill and the first token comes later; a large budget does the opposite. vLLM's tuning guide says smaller values give better inter-token latency and larger ones better time to first token. Sarathi-Serve chooses the budget from the inter-token latency target and the overhead of extra chunks.

## Try it

1. Press play at the defaults: continuous batching, mixed replies, whole prompts, 8 requests a second, batch 8. **Slots in use** reads 73%, **TTFT worst** 500.8 ms, and **Output tokens / s** 697.
2. Set **Batching** to Static (whole batch). **Slots in use** falls to 45%, **TTFT worst** rises to 3122 ms, **Peak queue** reaches 14, and **Output tokens / s** falls to 451.
3. Keep static batching and set **Reply lengths** to All 128 tokens. **Slots in use** rises to 66% and **Output tokens / s** to 618: a static batch wastes less when replies end together.
4. Set **Batching** back to continuous, **Reply lengths** to mixed, and **Prompt length** to 2048. **ITL worst** and **Longest step** read 130.4 ms: two long prompts were prefilled in one step while six replies waited.
5. Set **Prefill** to Chunks: 256 tokens a step. **ITL worst** falls to 15.2 ms, while **TTFT mean** rises from 464.1 ms to 575.1 ms.
6. Set **Prefill** to Chunks: 64 tokens a step. **ITL worst** is 9.2 ms, but **TTFT worst** reaches 4106.6 ms and **Output tokens / s** falls to 386: each prompt now holds a slot for dozens of steps before its first token.

## Model limits

This is a teaching model, not a benchmark. Step times come from a linear formula with illustrative constants; a real engine's depend on the model, precision, kernels and GPU. One GPU runs every step. Reply lengths are a fixed cycle of 8 values, KV blocks are reserved for the longest reply at admission, and there is no preemption, prefix caching or speculative decoding. Chunks have no extra cost here, though Sarathi-Serve measures one: each chunk's attention re-reads the cache of the chunks before it.

## Sources

- [Yu et al., Orca: A Distributed Serving System for Transformer-Based Generative Models (OSDI 2022)](https://www.usenix.org/conference/osdi22/presentation/yu): abstract, iteration-level scheduling and selective batching
- [Agrawal et al., Taming Throughput-Latency Tradeoff in LLM Inference with Sarathi-Serve (OSDI 2024; arXiv 2403.02310v3)](https://arxiv.org/abs/2403.02310): abstract; 1 Introduction (prefill compute-bound, decode memory-bound; stall-free scheduling); 3.1 (Figure 7, generation stalls); 4.1 Chunked-prefills; 4.3 Determining Token Budget
- [Daniel, Shen, Liang and Liaw, How continuous batching enables 23x throughput in LLM inference while reducing p50 latency (Anyscale, 22 June 2023)](https://www.anyscale.com/blog/continuous-batching-llm-inference): Naive batching / static batching; benchmarking results
- [vLLM documentation: Optimization and Tuning](https://docs.vllm.ai/en/latest/configuration/optimization.html): Chunked Prefill (decodes scheduled first; max_num_batched_tokens; enabled by default in V1); Performance Tuning with Chunked Prefill
