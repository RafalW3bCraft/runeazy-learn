## Overview

Semantic search needs to compare meanings, and comparing every item with every other is slow. An **embedding pipeline** does the expensive part once: a model turns each document into a vector, the vectors are stored, and searches compare vectors cheaply. In 2019 researchers at TU Darmstadt showed the difference with Sentence-BERT: finding the most similar pair among 10,000 sentences took about 65 hours with BERT reading pairs, and about 5 seconds with sentence embeddings. This lesson uses their figures.

## How it works

- **Pairs are expensive:** BERT compares two sentences by reading them together. For n sentences that is n(n - 1)/2 runs, 49,995,000 for 10,000, and the count grows with the square of n.
- **Embed once:** Sentence-BERT reads each sentence alone and produces a fixed-size vector, 10,000 runs for 10,000 sentences. Similar sentences get vectors with a high cosine similarity.
- **Cheap comparison:** comparing two stored vectors is simple arithmetic, so all pairs can be compared in seconds, and a new query needs only one model run.
- **Version every vector:** vectors from different models, or different versions of one model, live in different spaces and cannot be compared. Store the model version with each vector.
- **Re-embed on upgrade:** changing the model means running it again on every document and replacing the whole index, not just embedding new documents with the new model.
- **Keep the index current:** new and changed documents must be embedded, and deleted ones removed, or search will return stale or missing results.

## Try it

1. Press play at the defaults: 10,000 sentences, SBERT, model v1. **Seconds on one V100** reads 4.9.
2. Set **Method** to BERT: read every pair. **Seconds on one V100** reads 234,000, about 65 hours.
3. Set **Sentences** to 1,000. **Seconds on one V100** falls to 2,338, about 39 minutes.
4. Set **Method** to SBERT: embed once. **Seconds on one V100** reads 0.5.
5. Set **Sentences** to 100,000. **Seconds on one V100** reads 49.
6. Set **Model upgrade** to v2 for new sentences only. **Vectors comparable** reads no.

## Model limits

BERT's time per pair, about 4.7 ms, is derived from the paper's 65 hours for 49,995,000 pairs; SBERT's time uses its measured 2,042 sentences a second on a V100 GPU and leaves out the cosine comparisons, which the paper's 5-second figure includes. Model versions v1 and v2 are illustrative.

## Sources

- [Reimers and Gurevych, Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks (arXiv 1908.10084)](https://arxiv.org/abs/1908.10084): most similar pair in 10,000 sentences needs n(n-1)/2 = 49,995,000 BERT inference computations, about 65 hours on a V100 GPU, reduced to about 5 seconds with SBERT; a single query against Quora's 40 million questions would need over 50 hours with BERT; embeddings compared by cosine similarity; MEAN pooling by default; SBERT-base 2,042 sentences a second on GPU with smart batching (Table 7); averaged BERT embeddings score 54.81 and the CLS vector 29.19 on STS, below averaged GloVe at 61.32, SBERT-NLI-large 76.55 (Table 1)
- [Lewis et al., Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks (arXiv 2005.11401)](https://arxiv.org/abs/2005.11401): a document index built once with a fixed document encoder; updating the encoder would require re-indexing, which RAG avoided as costly
