## Overview

A **prompt** is all the text a model reads before answering: an instruction, some examples, then the question. Small changes to it can change results a lot. In 2022 Google researchers gave PaLM eight solved maths word problems before each new one. When the examples showed their reasoning step by step, a **chain of thought**, PaLM 540B solved 57% of the GSM8K test problems instead of 18%. This lesson uses the paper's published results.

## How it works

- **Few-shot examples:** showing solved examples in the prompt teaches the format and the task without changing the model. GPT-3 made this standard practice; the chain-of-thought paper used eight examples per prompt.
- **Chain of thought:** if each example writes out its reasoning before the answer, the model writes out reasoning too, and on multi-step problems that helps it reach the right number.
- **Scale:** the gain appears only in large models. Smaller models wrote fluent but illogical chains of thought, and PaLM 8B did slightly worse with them.
- **Robust to wording:** chains written by different people, and different sets of example problems, all beat standard prompting, though by varying amounts.
- **Reading the errors:** of 50 wrong answers checked by hand, 46% of the chains were almost right, with a calculator slip or one missing step; 54% had major errors of understanding.
- **Measuring prompts:** compare prompt versions on the same fixed test set with the same decoding. Here: 1,319 problems, greedy decoding, one change at a time.

## Try it

1. Press play at the defaults: PaLM 540B, examples with answers only. **Problems solved** reads 236 of 1,319.
2. Set **Examples show** to Reasoning, then answer. **Problems solved** rises to 751.
3. Set **Model** to PaLM 62B. **Problems solved** reads 394, a gain of 267.
4. Set **Model** to PaLM 8B. **Problems solved** reads 54, and **Gain from chain of thought** is -11.
5. Set **Examples show** to Answers only. **Problems solved** reads 65.
6. Set **Model** to PaLM 540B. **Problems solved** is back to 236.

## Model limits

Solve rates are the paper's GSM8K results for PaLM with greedy decoding (Table 2); counts of problems are those rates applied to the 1,319 test problems and rounded. The animated answers follow those rates; they are not real model outputs. Other models and tasks gain different amounts.

## Sources

- [Wei et al., Chain-of-Thought Prompting Elicits Reasoning in Large Language Models (arXiv 2201.11903)](https://arxiv.org/abs/2201.11903): PaLM 540B with eight chain-of-thought exemplars reaches state of the art on GSM8K; Table 2 GSM8K solve rates for PaLM 8B (4.9 standard, 4.1 chain of thought), 62B (9.6, 29.9), 540B (17.9, 56.9); emergent ability of scale, gains only around 100B parameters, smaller models produce fluent but illogical chains; greedy decoding; robust across annotators and exemplar sets; 46% of 50 wrong chains almost correct, 54% major errors; GSM8K 1,319 test problems; Roger's tennis balls exemplar
- [Brown et al., Language Models are Few-Shot Learners (arXiv 2005.14165)](https://arxiv.org/abs/2005.14165): few-shot prompting, giving a model demonstrations of the task in its context without gradient updates
