## Overview

A vector database finds the stored items nearest to a query vector, usually embeddings of text or images, so the nearest are the most similar in meaning. pgvector adds this to PostgreSQL: a `vector` column, distance operators and approximate indexes. Here a retrieval app embeds a user’s question and asks for the 10 nearest of 1,000 documents. The HNSW index answers by walking a graph instead of computing all 1,000 distances. You choose `hnsw.ef_search`, the index’s `m` and whether the query filters on a category. The vectors here have two dimensions so every number can be computed exactly; real embeddings have hundreds.

## How it works

- **Embeddings as points:** an embedding model maps each document and each question to a vector; similar meanings land close together. pgvector ranks by `<->` (Euclidean), `<=>` (cosine distance) or `<#>` (negative inner product).
- **Exact search reads every row:** without an index, `ORDER BY embedding <-> $1 LIMIT 10` computes the distance to every row and sorts: 1,000 distances here, a million on a million rows. The answer is exact.
- **The HNSW graph:** the index links each vector to about `m` near neighbours, in layers that thin out towards the top. A search descends the sparse top layer greedily, then explores the bottom layer best-first. At the defaults it computes 150 distances per query instead of 1,000.
- **ef_search trades recall for work:** the search keeps the `ef_search` best candidates, 40 by default. Fewer means less work and more missed neighbours: with m=4, ef_search 10 finds 90% of the true nearest ten.
- **m and the build:** `m`, 16 by default, and `ef_construction`, 64, are fixed when the index is built. Too few links break the graph into islands: m=2 finds 35%. More links cost memory and build time.
- **Filtering after the index:** a `WHERE` clause is applied to what the index returns. With 10% of rows matching and ef_search 40, a query gets 3.8 rows on average instead of 10. pgvector 0.8’s iterative index scans, off by default in 0.8.x, keep scanning until enough rows match or `hnsw.max_scan_tuples` is reached.

## Try it

1. Press play at the defaults: ef_search 40, m 16, no filter. Each question goes to the embedding model, then PostgreSQL, which walks the index and returns ten rows. **Recall** reads 100% and **Distances** 150, against **Exact scan** 1000.
2. Set **m (links per node)** to 4 and **hnsw.ef_search** to 10. Less work, but some answers are no longer the true nearest. **Recall** reads 90% and **Distances** 50.
3. Set **m (links per node)** to 2 and **hnsw.ef_search** to 40. Most answers are wrong, and some queries return fewer than ten rows. **Recall** reads 35% and **Rows back** 9.6.
4. Set **m (links per node)** to 16 and **WHERE category** to shoes, filtered after. Answers come back short. **Rows back** reads 3.8 and **Recall** 38%.
5. Set **WHERE category** to shoes, iterative scan. Every query gets its ten rows, at the price of a longer walk. **Rows back** reads 10 and **Distances** 239.

## Sources

- [pgvector README](https://github.com/pgvector/pgvector)
- [pgvector 0.8.0 release: iterative index scans](https://www.postgresql.org/about/news/pgvector-080-released-2952/)
- [Malkov and Yashunin: Efficient and robust approximate nearest neighbor search using HNSW graphs](https://arxiv.org/abs/1603.09320)
- [pgvector CHANGELOG](https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md): HNSW added in 0.5.0 (2023-08-28), iterative index scans in 0.8.0 (2024-10-30); the unreleased 1.0.0 enables them by default for HNSW
