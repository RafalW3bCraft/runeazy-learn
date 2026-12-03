## Overview

A language model never sees letters or words. A **tokenizer** first cuts the text into tokens, pieces drawn from a fixed vocabulary: whole common words, parts of rarer ones, punctuation, spaces. Everything about the model is counted in tokens: what it was trained on, what it can read at once, what it costs to run. This lesson tokenizes a page, a report and a book with Llama 2's and Llama 3's tokenizers, and asks whether each fits GPT-3's 2,048-token window or Llama 3's 128K.

## How it works

- **Tokens:** a token can be a word, part of a word or a symbol. Common words get a token of their own; rare words are built from several pieces, so any text can be written with the vocabulary.
- **Byte-pair encoding:** tokenizers like these are built by repeatedly merging the most frequent pair of symbols in a large sample of text into a new symbol. The vocabulary size is the starting symbols plus the number of merges.
- **Vocabulary:** Llama 3 uses 128K tokens: 100K from OpenAI's tiktoken tokenizer and 28K more to support non-English languages better.
- **Characters per token:** on English text Llama 3's tokenizer averages 3.94 characters per token against Llama 2's 3.17. The same page takes 761 tokens instead of 946, and the model reads more text for the same training compute.
- **Context window:** a model attends to a fixed number of tokens at once, prompt and answer together. GPT-3's window was 2,048 tokens; Llama 3's is 128K.
- **Splitting long text:** text longer than the window must be split into pieces, summarised or searched. A 60,000-character report needs 10 pieces for a 2,048-token window and fits whole in 128K.

## Try it

1. Press play at the defaults: a page, Llama 3's tokenizer, a 2,048-token window. **Tokens** reads 761 and **Share of the window** 37%.
2. Set **Text** to A report (60,000). **Tokens** reads 15,228 and **Fits with the answer** no: **Pieces needed** 10.
3. Set **Context window** to 128K tokens (Llama 3). **Fits with the answer** reads yes, at 12% of the window.
4. Set **Text** to A book (500,000). **Tokens** reads 126,904: 97% of the window, and it still fits.
5. Set **Tokenizer** to Llama 2: 3.17 characters a token. **Tokens** rises to 157,729 and **Fits with the answer** no.
6. Set **Context window** to 2,048 tokens (GPT-3). **Pieces needed** reads 102.

## Model limits

Characters per token are Meta's English averages; code, numbers and other languages tokenize very differently. Document lengths are round illustrations. 500 tokens are reserved for the answer. 128K is taken as 131,072 tokens. Fitting in the window does not mean the model uses all of it equally well.

## Sources

- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): abstract (context window of up to 128K tokens); 3.2 / Table 3 (128K-token vocabulary: 100K from tiktoken plus 28K for non-English languages; compression on English improved from 3.17 to 3.94 characters per token, letting the model read more text for the same training compute)
- [Sennrich, Haddow and Birch, Neural Machine Translation of Rare Words with Subword Units (ACL 2016)](https://arxiv.org/abs/1508.07909): byte-pair encoding iteratively replaces the most frequent pair with a new symbol; open-vocabulary translation; final vocabulary = initial vocabulary plus merge operations
- [Brown et al., Language Models are Few-Shot Learners (arXiv 2005.14165)](https://arxiv.org/abs/2005.14165): 2 (GPT-3's context window of 2,048 tokens)
