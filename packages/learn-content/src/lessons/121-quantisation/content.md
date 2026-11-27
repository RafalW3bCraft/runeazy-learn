## Overview

Quantisation represents values using a smaller numerical format and a scale or related mapping. It can reduce parameter storage and memory traffic.

## How it works

- **Worked example:** Forty parameters encoded at eight bits need forty payload bytes. Changing bit width changes this ideal payload size proportionally.
- **Operational tradeoffs:** Scales, metadata and higher precision operations add overhead. Accuracy and speed depend on the quantisation scheme and supported hardware.
- **Calculation:** At baseline, parameter count is 40 and bits per parameter is 8. The result is 40.00 parameter bytes. Doubling parameter count gives 80.00; doubling bits per parameter gives 80.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is parameter count. The second quantity is bits per parameter.

## Try it

1. Press play at the defaults. With Parameter count = 40, Bits per parameter = 8, the parameter bytes reading is 40.
2. Double parameter count. The result becomes 80.00 parameter bytes.
3. Restore parameter count and double bits per parameter. The result becomes 80.00 parameter bytes.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


