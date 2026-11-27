## Overview

Language models assign probabilities to possible next tokens conditioned on context. Repeating selection and appending tokens generates a sequence.

## How it works

- **Worked example:** The toy vocabulary has two positive weights. Weights four and eight give the first candidate a probability of about 33.33 percent.
- **Operational tradeoffs:** A likely continuation can contain factual errors. Evaluate generated answers against evidence and the intended task.
- **Calculation:** At baseline, first candidate weight is 4 and second candidate weight is 8. The result is 33.33 probability percent. Doubling first candidate weight gives 50.00; doubling second candidate weight gives 20.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is first candidate weight. The second quantity is second candidate weight.

## Try it

1. Press play at the defaults. With First candidate weight = 4, Second candidate weight = 8, the probability percent reading is 33.33.
2. Double first candidate weight. The result becomes 50.00 probability percent.
3. Restore first candidate weight and double second candidate weight. The result becomes 20.00 probability percent.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


