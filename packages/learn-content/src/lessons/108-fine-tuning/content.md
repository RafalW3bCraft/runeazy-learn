## Overview

A pre-trained model knows language in general; **fine-tuning** trains it further on examples of one task. Full fine-tuning updates every weight, which for GPT-3 means 175 billion of them and a 350 GB copy per task. **LoRA** freezes the model and learns a small low-rank update for a few weight matrices instead. This lesson uses Microsoft's published GPT-3 results on WikiSQL, turning English questions into SQL, to compare the two.

## How it works

- **Full fine-tuning:** every weight gets a gradient and an optimiser state. On GPT-3 175B that needs about 1.2 TB of GPU memory to train and yields a whole new 350 GB model per task.
- **Low-rank update:** LoRA keeps a weight matrix W frozen and adds B times A, two thin matrices of rank r. For one 12,288-wide matrix that is 2 x 12,288 x r trainable numbers instead of about 151 million.
- **Which weights:** with a fixed budget, adapting both the query and value projections, Wq and Wv, did better than putting everything into one matrix.
- **Rank:** surprisingly small ranks suffice. With Wq and Wv adapted, rank 1 reached 73.4% on WikiSQL against 73.8% for full fine-tuning.
- **Storage and switching:** a LoRA checkpoint at rank 4 is about 35 MB instead of 350 GB, so one copy of the base model can serve many tasks by swapping small updates.
- **When not to fine-tune:** fine-tuning bakes behaviour into weights. Facts that change are better kept outside the model and retrieved, since updating weights means training again.

## Try it

1. Press play at the defaults: LoRA on Wq and Wv at rank 4. **WikiSQL accuracy** reads 73.7 with **Trainable (millions)** 18.9.
2. Set **Rank r** to 1. **WikiSQL accuracy** reads 73.4 with **Trainable (millions)** 4.7.
3. Set **LoRA on** to Wq only. **WikiSQL accuracy** falls to 68.8.
4. Set **Rank r** to 64. **WikiSQL accuracy** reads 70.0: more rank on one matrix does not catch up.
5. Set **LoRA on** to Wq, Wk, Wv, Wo. **WikiSQL accuracy** reads 73.9 with **Trainable (millions)** 604.
6. Set **Method** to Full fine-tuning. **WikiSQL accuracy** reads 73.8, and **Training memory (GB)** rises to 1200.

## Model limits

Accuracies are the paper's WikiSQL validation results for GPT-3 175B, which it reports vary by about 0.5 points between runs; differences smaller than that are noise. Checkpoint sizes assume 2 bytes a parameter. Training memory is the paper's two figures, 1.2 TB and 350 GB, not a calculation for each setting.

## Sources

- [Hu et al., LoRA: Low-Rank Adaptation of Large Language Models (arXiv 2106.09685)](https://arxiv.org/abs/2106.09685): frozen W plus trainable BA of rank r; GPT-3 175B, trainable parameters reduced by 10,000 times and GPU memory by 3 times; VRAM 1.2 TB to 350 GB; rank 4 on Wq and Wv, checkpoint 350 GB to 35 MB; 25% training speedup; Table 4 (full fine-tuning 175,255.8M, 73.8 WikiSQL; LoRA 4.7M 73.4, 37.7M 74.0); Table 5 (18M budget: Wq and Wv best); Table 6 (WikiSQL by rank and matrices, ±0.5%)
- [Lewis et al., Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks (arXiv 2005.11401)](https://arxiv.org/abs/2005.11401): parametric-only models need further training to update their behaviour as the world changes, while a retrieval index can be replaced
