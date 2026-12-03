## Overview

A large language model is paid for twice. **Training** reads trillions of tokens and adjusts billions of weights, once, on thousands of GPUs for weeks. **Inference** runs the finished model for every token it generates, for every user, every day it is in service. This lesson compares the two for Llama 3's 8, 70 and 405 billion parameter models, and finds how long it takes for the cost of answering to match the cost of learning.

## How it works

- **Training compute:** a dense transformer takes about 6 FLOPs per parameter per training token. Llama 3 405B on 15.6 trillion tokens: 6 x 405 billion x 15.6 trillion, the 3.8 x 10^25 FLOPs Meta reports.
- **Inference compute:** generating one token takes about 2 FLOPs per parameter: 810 billion for the 405B model, 16 billion for the 8B.
- **Once versus forever:** training is a fixed, up-front cost; inference grows with every user and every day. Running on 16,384 GPUs at Llama 3's measured 400 TFLOPs each, the 405B model's training is about 67 days of compute.
- **Break-even:** dividing training by daily inference gives 3 x training tokens / tokens served per day: independent of model size. Serving 100 billion tokens a day, inference matches training in about 468 days; at a trillion a day, in 47.
- **Smaller, longer-trained models:** because inference cost scales with parameters, Meta trained its smaller Llama 3 models for much longer than is compute-optimal; they perform better than compute-optimal models at the same inference budget.
- **Serving fleet:** inference needs GPUs running all day: about 2,344 H100s for the 405B model at 100 billion tokens a day in this model, 46 for the 8B model.

## Try it

1. Press play at the defaults: the 405B model serving 100 billion tokens a day. **Training compute** reads 3.8e+25 FLOPs and **Days to match training** 468.
2. Set **Tokens served a day** to 1 trillion. **Days to match training** falls to 47 and **GPUs serving all day** reads 23,438.
3. Set **Model** to 8B parameters. **Days to match training** reads 45, but **GPUs serving all day** falls to 463.
4. Set **Tokens served a day** to 1 billion. **Days to match training** reads 45,000.
5. Set **Model** to 70B parameters. **Training days, 16K GPUs** reads 11.1.
6. Set **Model** to 405B parameters. **Days to match training** reads 46,800 and **GPUs serving all day** 23.

## Model limits

Both rules, 6 and 2 FLOPs per parameter per token, ignore attention's extra cost for long contexts and treat the network as dense. Inference is assumed to run at the same 400 TFLOPs per GPU as training; real serving is often limited by memory bandwidth, batching and latency targets, so it usually needs more GPUs. The 8B and 70B models are assumed to see 15 trillion tokens, the corpus size Meta gives; fine-tuning, experiments and failed runs are not counted.

## Sources

- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): 1 (pre-trained on about 15T tokens; flagship pre-trained with 3.8 x 10^25 FLOPs on 15.6T tokens with 405B parameters; smaller models trained much longer than compute-optimal, better at the same inference budget); 3.3.2 Table 4 (400 TFLOPs per GPU, 41% MFU on 16,384 GPUs); 6.1 (405B in BF16 does not fit one 8-GPU machine; inference on 16 GPUs across two machines; FP8 quantization)
- [Kaplan et al., Scaling Laws for Neural Language Models (arXiv 2001.08361)](https://arxiv.org/abs/2001.08361): 2.1 (forward pass about 2N FLOPs per token; training about 6N per token)
