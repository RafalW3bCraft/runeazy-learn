## Overview

A transformer reads text as a sequence of tokens and, in every layer, lets each token gather information from the others. The mechanism is **attention**. For every token the layer makes three vectors: a **query** (what this token is looking for), a **key** (what it offers to be found by) and a **value** (what it passes on). A token's query is compared with every key, the scores become weights, and the token's new vector is the weighted sum of the values: softmax(QKᵀ / √d_k) V. Here one attention head works on four tokens, "The cat sat down", with vectors small enough to check by hand. It is a teaching model of one head, not a trained model.

## How it works

- **Queries, keys and values:** each token's embedding is multiplied by three learned matrices, W_Q, W_K and W_V, to give its q, k and v. Here they are given directly: q(sat) = [0, 4, 2, 0], k(cat) = [0, 2, 0, 0] and v(cat) = [0, 1]. The query and key decide how much one token attends to another; the value decides what it receives.
- **Scores and scaling:** the score of a query against a key is their dot product: q(sat) · k(cat) = 4 × 2 = 8. Scores are divided by √d_k, the square root of the key length: here √4 = 2, so 8 becomes 4. The paper that introduced the transformer explains why: if the numbers in q and k were independent with mean 0 and variance 1, their dot product would have variance d_k, and the authors suspect such large scores push softmax into regions with extremely small gradients.
- **The causal mask:** a model that writes text one token at a time must not use tokens after the one it is on. Before softmax, every score for a later position is set to minus infinity, which becomes a weight of exactly 0. So sat may attend to The, cat and itself, but not to down. An encoder such as BERT reads the whole text and uses no causal mask.
- **Softmax and the weighted sum:** softmax raises e to each visible score and divides by their sum, so the weights are positive and add up to 1. sat's scores 0, 4 and 2 become 0.016, 0.867 and 0.117. The output is 0.016 × v(The) + 0.867 × v(cat) + 0.117 × v(sat) = [0.13, 0.98]: mostly cat's value.
- **Heads and the quadratic cost:** a layer runs several heads side by side, each with its own W_Q, W_K and W_V, and joins their outputs; the original transformer used 8 heads with d_k = 64. A dense score matrix holds one score for every pair of tokens: n × n per head, per layer. Doubling a context from 1,024 to 2,048 tokens makes four times as many scores, which is why long contexts are expensive.

## Try it

1. Press play at the defaults: query **sat**, causal mask on, scaling on. Each token's key travels to **SCORES**, and the key from **DOWN** is refused as masked. **Weight on cat** reads 86.7% and **Masked keys** 1; the output is [0.13, 0.98].
2. Set **Causal mask** to Off. down's key now gets a score of 0 and a small weight. **Masked keys** reads 0 and **Weight on cat** drops to 85.3%.
3. Set **Causal mask** back to On and **Scale by √d_k** to Off. The scores are twice as far apart, 0, 8 and 4, and softmax sharpens: **Largest score** reads 8 and **Weight on cat** 98.2%.
4. Set scaling back On and **Query token** to down. The last token sees every token and scores cat, sat and down equally: **Most attention** reads cat 31.9% and **Masked keys** 0.
5. Set **Sequence length** to 2048. **Score cells per head** goes from 1,048,576 to 4,194,304: twice the tokens, four times the scores.

## Model limits

This is a teaching model: one head, four tokens and hand-picked vectors, with no training, no positional information, no output projection, residual connection or layer normalisation. The values shown are rounded; the simulation computes them in full. The animation sends one query's row at a time and slowly; a real model computes every row of every head at once as matrix multiplications on a GPU. The score count assumes a dense score matrix; inference engines reorganise this work but the number of query-key pairs is still n × n.

## Sources

- [Vaswani et al., Attention Is All You Need (arXiv:1706.03762, 2017; v7 revised 2 Aug 2023)](https://arxiv.org/abs/1706.03762): 3.2.1 Scaled Dot-Product Attention and footnote 1; 3.2.2 Multi-Head Attention; 3.2.3 Applications of Attention in our Model; Table 1
- [PyTorch 2.15: torch.nn.functional.scaled_dot_product_attention](https://docs.pytorch.org/docs/2.15/generated/torch.nn.functional.scaled_dot_product_attention.html): reference implementation, default scale 1/√E and the lower-triangular causal mask filled with minus infinity
