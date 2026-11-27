## Overview

Attention combines value vectors using weights derived from query and key compatibility. Positional information helps represent sequence order.

## How it works

- **Worked example:** For a dense attention score table, sequence length squared times head count estimates score cells. Forty tokens and eight heads give 12800 cells.
- **Operational tradeoffs:** This counts conceptual score entries. Efficient implementations can avoid materializing the complete table and have different memory costs.
- **Calculation:** At baseline, sequence tokens is 40 and attention heads is 8. The result is 12800.00 attention score cells. Doubling sequence tokens gives 51200.00; doubling attention heads gives 25600.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is sequence tokens. The second quantity is attention heads.

## Try it

1. Press play at the defaults. With Sequence tokens = 40, Attention heads = 8, the attention score cells reading is 12800.
2. Double sequence tokens. The result becomes 51200.00 attention score cells.
3. Restore sequence tokens and double attention heads. The result becomes 25600.00 attention score cells.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


