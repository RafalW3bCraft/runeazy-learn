## Overview

A language model's knowledge is frozen in its weights at training time. **Retrieval-augmented generation**, RAG, adds a lookup: find the passages most relevant to the question in an index of documents, then have the model answer from them. In 2020 Facebook AI researchers showed that swapping the index changes what the model knows, with no retraining. This lesson uses their published experiment: 82 world leaders who changed between 2016 and 2018, asked about with an index from each year.

## How it works

- **Retrieve then generate:** the question is embedded, the closest passages are found, and the generator reads the question and those passages together to write the answer.
- **Passages and vectors:** RAG's index was Wikipedia split into 100-word passages, 21 million of them for the December 2018 dump, each stored as a vector for fast maximum-inner-product search.
- **Top k:** only the best few passages are passed on. RAG was trained with 5 or 10 and the number can be changed at test time.
- **Fresh knowledge:** because facts live in the index, replacing it updates the model's answers. A model with knowledge only in its weights needs further training instead.
- **Open book beats closed book:** on Natural Questions RAG, with about 626 million trainable parameters, scored 44.5 against 34.5 for an 11-billion-parameter T5 answering from memory alone.
- **Measure both stages:** an answer can fail because retrieval missed the right passage or because the generator misread it. The paper reports retrieval recall separately from answer accuracy.

## Try it

1. Press play at the defaults: a December 2018 index, questions about 2018 leaders. **Answered correctly** reads 68%.
2. Set **Questions about** to Leaders in 2016. **Answered correctly** falls to 12%.
3. Set **Index built from** to Wikipedia, Dec 2016. **Answered correctly** reads 70%.
4. Set **Questions about** to Leaders in 2018. **Answered correctly** falls to 4%.
5. Set **Index built from** to Wikipedia, Dec 2018. **Answered correctly** is back to 68%.
6. Set **Questions about** to Leaders in 2016 again. **Index matches the year** reads no.

## Model limits

The four accuracies are the paper's published results for its 82 questions; this lesson does not run a retriever. The animated answers follow those rates. Counts of leaders are the percentages applied to 82 and rounded.

## Sources

- [Lewis et al., Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks (arXiv 2005.11401)](https://arxiv.org/abs/2005.11401): DPR retriever with BERT-base query and document encoders, BART-large generator; December 2018 Wikipedia split into disjoint 100-word chunks, 21M documents, MIPS index with FAISS and HNSW; top k, k of 5 or 10 in training, set at test time; document encoder and index kept fixed; index hot-swapping with December 2016 and 2018 indexes for 82 world leaders: 70%, 68%, 12%, 4%; parametric-only models need further training to update; Natural Questions exact match RAG-Sequence 44.5 vs closed-book T5-11B 34.5; 626M trainable parameters; NQ answer recall at K reported separately (Figure 3)
