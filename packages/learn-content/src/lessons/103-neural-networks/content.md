## Overview

Neural networks compose parameterized operations into layers. Optimization changes weights to reduce a training objective.

## How it works

- **Worked example:** A neuron computes two times the input minus a bias, then applies ReLU. Input four and bias eight yield zero.
- **Operational tradeoffs:** An individual activation reveals only one local computation. Network quality depends on data, architecture and optimization across all layers.
- **Calculation:** At baseline, input value is 4 and bias is 8. The result is 0.00 activation. Doubling input value gives 8.00; doubling bias gives 0.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is input value. The second quantity is bias.

## Try it

1. Press play at the defaults. With Input value = 4, Bias = 8, the activation reading is 0.
2. Double input value. The result becomes 8.00 activation.
3. Restore input value and double bias. The result becomes 0.00 activation.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


