## Overview

Retrieval-augmented generation selects external material and supplies it as model context. Retrieval and generation each have their own failure modes.

## How it works

- **Worked example:** Four retrieved chunks of eight tokens add 32 context tokens. More chunks consume more budget and can introduce distracting material.
- **Operational tradeoffs:** Retrieval relevance does not guarantee an answer is supported. Check evidence coverage, citations and behavior when documents lack an answer.
- **Calculation:** At baseline, retrieved chunks is 4 and tokens per chunk is 8. The result is 32.00 retrieved tokens. Doubling retrieved chunks gives 64.00; doubling tokens per chunk gives 64.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is retrieved chunks. The second quantity is tokens per chunk.

## Try it

1. Press play at the defaults. With Retrieved chunks = 4, Tokens per chunk = 8, the retrieved tokens reading is 32.
2. Double retrieved chunks. The result becomes 64.00 retrieved tokens.
3. Restore retrieved chunks and double tokens per chunk. The result becomes 64.00 retrieved tokens.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


