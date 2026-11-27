## Overview

An embedding represents an item as a vector learned for a task. Similarity is computed with a chosen metric and depends on the embedding model.

## How it works

- **Worked example:** The lab reduces vectors to one dimension so distance is the absolute difference. Coordinates four and eight are four units apart.
- **Operational tradeoffs:** Distances from different embedding models are not directly comparable. Similarity needs evaluation against the intended retrieval task.
- **Calculation:** At baseline, first coordinate is 4 and second coordinate is 8. The result is 4.00 distance. Doubling first coordinate gives 0.00; doubling second coordinate gives 12.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is first coordinate. The second quantity is second coordinate.

## Try it

1. Press play at the defaults. With First coordinate = 4, Second coordinate = 8, the distance reading is 4.
2. Double first coordinate. The result becomes 0.00 distance.
3. Restore first coordinate and double second coordinate. The result becomes 12.00 distance.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


