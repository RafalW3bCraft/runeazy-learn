## Overview

A prompt supplies instructions, context and examples to condition a model. Clear task criteria make outputs easier to assess.

## How it works

- **Worked example:** A forty token toy budget with eight instruction tokens leaves 32 tokens for other material. Change instruction length to inspect the tradeoff.
- **Operational tradeoffs:** Detailed instructions consume context and can still be misunderstood. Test prompts on representative examples and ambiguous inputs.
- **Calculation:** At baseline, context budget tokens is 40 and instruction tokens is 8. The result is 32.00 budget remaining. Doubling context budget tokens gives 72.00; doubling instruction tokens gives 24.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is context budget tokens. The second quantity is instruction tokens.

## Try it

1. Press play at the defaults. With Context budget tokens = 40, Instruction tokens = 8, the budget remaining reading is 32.
2. Double context budget tokens. The result becomes 72.00 budget remaining.
3. Restore context budget tokens and double instruction tokens. The result becomes 24.00 budget remaining.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


