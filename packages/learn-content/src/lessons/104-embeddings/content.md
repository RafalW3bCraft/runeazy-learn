## Overview

Computers compare numbers, not meanings. An **embedding** gives each word a list of numbers, a vector, learned so that words used in similar ways get similar vectors. Then similarity becomes geometry: close vectors mean related words, and even directions mean something. This lesson uses ten hand-made word vectors with four numbers each, so the arithmetic can be followed, and reproduces the kind of result word2vec made famous: king minus man plus woman lands on queen.

## How it works

- **Vectors:** each word is a point in a space with one axis per number. Here the four numbers are made by hand to mean royalty, female, place and capital; in learned embeddings the axes have no names and there are hundreds of them.
- **Cosine similarity:** closeness is measured by the angle between two vectors, the cosine: 1 for the same direction, 0 for unrelated. Length is ignored, so a strong and a weak version of the same meaning still match.
- **Vector arithmetic:** directions carry meaning. king - man + woman removes maleness and adds femaleness; the nearest remaining word is queen. word2vec's papers report the same with learned vectors, and madrid - spain + france lands on paris.
- **Learned from text:** real embeddings are learned by predicting words from their neighbours. word2vec learned high-quality vectors from 1.6 billion words in under a day, and an optimised Skip-gram implementation could train on over 100 billion words a day.
- **Dimensions:** with too few numbers, different meanings collapse onto the same direction. Using only the first two numbers here, queen points exactly the same way as man, and madrid - spain + france barely separates paris from woman.
- **Beyond words:** the same idea embeds sentences, documents and images, so a search can find text with the same meaning but none of the same words.

## Try it

1. Press play at the defaults: the query queen, four numbers per word. **Nearest word** reads princess at **Cosine similarity** 0.993, with **Runner-up** man.
2. Set **Query** to king - man + woman. **Nearest word** reads queen, at 1.
3. Set **Query** to madrid - spain + france. **Nearest word** reads paris and **Margin over runner-up** 0.56.
4. Set **Numbers per word** to 2. **Nearest word** is still paris, but **Margin over runner-up** falls to 0.001.
5. Set **Query** to queen. **Nearest word** reads man, at 1.
6. Set **Numbers per word** to 4. **Nearest word** is princess again.

## Model limits

The ten vectors and their four named dimensions are made by hand for this lesson; real embeddings are learned, have hundreds of unnamed dimensions and are never this tidy. Queries exclude their own words from the answers, as word2vec's analogy tests do. The numbers shown are for these toy vectors only.

## Sources

- [Mikolov, Chen, Corrado and Dean, Efficient Estimation of Word Representations in Vector Space (arXiv 1301.3781)](https://arxiv.org/abs/1301.3781): vector("King") - vector("Man") + vector("Woman") closest to Queen; search by cosine distance, discarding the question words; CBOW and Skip-gram; less than a day to learn vectors from 1.6 billion words; Google News corpus of about 6B tokens, vocabulary of 1 million words; accuracy rising with dimensionality and data
- [Mikolov et al., Distributed Representations of Words and Phrases and their Compositionality (arXiv 1310.4546)](https://arxiv.org/abs/1310.4546): vec("Madrid") - vec("Spain") + vec("France") closer to vec("Paris") than any other word; Skip-gram training on more than 100 billion words in one day on a single machine; phrases such as Air Canada
