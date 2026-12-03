## Overview

To know whether a model is good enough, you need a test that matches the job, a baseline to compare with, and a sense of how much the score could move by chance. In 2021 researchers at UC Berkeley and elsewhere published **MMLU**, 14,079 four-choice test questions across 57 subjects, and measured GPT-3 on it. This lesson uses their results to show what a single accuracy number hides.

## How it works

- **Baselines:** with four choices, random guessing scores 25%. GPT-3 models up to 13 billion parameters scored about that; the 175-billion-parameter model reached 43.9%. Always compare with chance and with a target, here the authors' estimate of expert level, 89.8%.
- **Breaking it down:** an average hides weak areas. GPT-3 175B scored 50.4% in social sciences but 36.7% in STEM, and near chance on some subjects such as law and morality.
- **Uncertainty:** a score from n questions has a margin of error. For accuracy p, a 95% interval is about 1.96 x √(p(1 - p) / n): ±0.8 points on all 14,079 questions, ±10 on 100.
- **Test the right thing:** MMLU tests knowledge without training on the task, few-shot or zero-shot. A model tuned on similar questions, like UnifiedQA, is tested under different conditions, and its score means something different.
- **Calibration:** a model should know when it is likely wrong. GPT-3's average confidence was up to 24 points away from its actual accuracy.
- **Fixed, versioned test sets:** compare models and versions on the same questions, graded the same way, and report the breakdown and the interval with the score.

## Try it

1. Press play at the defaults: GPT-3 175B, all subjects, all 14,079 questions. **Accuracy (%)** reads 43.9 with **Interval, ± points** 0.8.
2. Set **Subjects** to STEM. **Accuracy (%)** falls to 36.7.
3. Set **Subjects** to Social sciences. **Accuracy (%)** reads 50.4.
4. Set **Model** to GPT-3 13B. **Accuracy (%)** reads 25.6, only 0.6 **Points above chance**.
5. Set **Questions asked** to 100. **Interval, ± points** widens to 8.6.
6. Set **Model** to GPT-3 175B. **Accuracy (%)** reads 50.4 with an interval of 9.8.

## Model limits

Accuracies are the paper's published averages for each broad discipline (Table 1); the lesson does not run the models. The interval is a normal approximation for questions drawn at random, and it is computed for whatever number of questions you choose, even where a discipline has fewer questions than that.

## Sources

- [Hendrycks et al., Measuring Massive Multitask Language Understanding (arXiv 2009.03300)](https://arxiv.org/abs/2009.03300): 57 tasks, four-choice questions; 15,908 questions, test set 14,079, at least 100 test examples per subject; random chance 25%; GPT-3 Small (2.7B), Medium (6.7B), Large (13B) and X-Large (175B) via the OpenAI API, few-shot; models up to 13B near chance, 175B 43.9%; Table 1 by discipline (GPT-3 175B humanities 40.8, social science 50.4, STEM 36.7, other 48.8; GPT-3 13B 27.1, 25.6, 24.3, 26.5, average 26.0; UnifiedQA 45.6, 56.6, 40.2, 54.6, average 48.9); lopsided performance, almost 70% on the best subject, near random on law and morality; expert-level accuracy estimated at 89.8%; average confidence up to 24% off actual accuracy; zero-shot and few-shot evaluation only, UnifiedQA under distribution shift
