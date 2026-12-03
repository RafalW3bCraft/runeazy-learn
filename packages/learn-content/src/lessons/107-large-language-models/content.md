## Overview

A **large language model** does one thing over and over: given the text so far, it scores every token it knows as the possible next one. A **sampler** turns the scores into probabilities and picks one; the token is appended and the model runs again. This lesson uses eight illustrative scores after the prompt "The capital of France is" and lets you change the two settings most APIs expose, **temperature** and **top-p**, to see how they trade a dull, safe answer against a varied but sometimes wrong one.

## How it works

- **Next-token prediction:** the model outputs a score, a logit, for every token in its vocabulary. Training on huge amounts of text makes likely continuations score high. GPT-3 has 175 billion parameters and was trained on 300 billion tokens.
- **Softmax and temperature:** softmax turns scores into probabilities that add up to 1, after dividing each score by the temperature. Below 1 the top token gains; above 1 the distribution flattens and unlikely tokens gain.
- **Top-p sampling:** nucleus sampling keeps the smallest set of most likely tokens whose probabilities add up to at least p, and draws only from those, cutting the unreliable tail. GPT-3's authors sampled poems at temperature 1 with top-p 0.9.
- **One token at a time:** the chosen token is appended and the model runs again. Each answer is a chain of draws, so one bad draw early changes everything after it.
- **In-context learning:** GPT-3 does new tasks from a description and a few examples in the prompt, without any change to its weights. The examples must fit its 2,048-token context window.
- **Decoding trade-off:** always taking the top token gives text that is bland and repetitive; sampling the whole distribution lets in nonsense. Temperature and top-p set where to stand between them.

## Try it

1. Press play at the defaults: temperature 1, top-p off. **Chance of " Paris"** reads 92% and **Wrong cities per 1,000** reads 3.3.
2. Set **Temperature** to 0.2. **Chance of " Paris"** reads 100%: the sampler always picks the top token.
3. Set **Temperature** to 1.5. **Chance of " Paris"** falls to 75% and **Wrong cities per 1,000** rises to 20.9.
4. Set **Top-p** to 0.9. **Tokens kept** falls to 4 and **Wrong cities per 1,000** to 0.
5. Set **Temperature** to 0.7. **Tokens kept** reads 1: Paris alone covers 90%.
6. Set **Top-p** to 1 (off). **Chance of " Paris"** reads 98%.

## Model limits

The eight scores are made up to show the mechanics; a real model scores tens of thousands of tokens, and its scores depend on the whole prompt. Only the first token of the answer is modelled. Wrong cities are Lyon and Berlin; other tokens may start a correct answer, such as "located in Paris".

## Sources

- [Brown et al., Language Models are Few-Shot Learners (arXiv 2005.14165)](https://arxiv.org/abs/2005.14165): GPT-3, an autoregressive language model with 175 billion parameters; 96 layers; trained for 300 billion tokens; context window nctx = 2048; applied without gradient updates, with tasks and demonstrations given as text; poems sampled at temperature 1 with nucleus sampling, P = 0.9
- [Holtzman et al., The Curious Case of Neural Text Degeneration (arXiv 1904.09751)](https://arxiv.org/abs/1904.09751): nucleus sampling, the top-p vocabulary as the smallest set whose probability is at least p; softmax with temperature, exp(u/t); maximisation-based decoding such as beam search leads to text that is bland, incoherent or repetitive; truncating the unreliable tail of the distribution
