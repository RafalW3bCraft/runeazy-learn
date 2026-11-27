## Overview

Tokenizers map text to discrete model vocabulary items. A token can cover a word, part of a word or another byte sequence.

## How it works

- **Worked example:** A context budget of forty toy tokens with eight already consumed leaves 32. This arithmetic accepts token counts rather than tokenizing text.
- **Operational tradeoffs:** Actual counts depend on the tokenizer and input. Prompt, retrieved context and output compete for the available context window.
- **Calculation:** At baseline, context budget tokens is 40 and consumed tokens is 8. The result is 32.00 token budget remaining. Doubling context budget tokens gives 72.00; doubling consumed tokens gives 24.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is context budget tokens. The second quantity is consumed tokens.

## Try it

1. Press play at the defaults. With Context budget tokens = 40, Consumed tokens = 8, the token budget remaining reading is 32.
2. Double context budget tokens. The result becomes 72.00 token budget remaining.
3. Restore context budget tokens and double consumed tokens. The result becomes 24.00 token budget remaining.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


