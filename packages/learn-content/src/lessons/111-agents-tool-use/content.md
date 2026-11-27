## Overview

An agent loop selects an action, executes an allowed tool and returns the observation to the model. The application enforces tool permissions and stopping conditions.

## How it works

- **Worked example:** Four iterations allowing eight tool calls per iteration permit at most 32 calls. A budget bounds the amount of tool work.
- **Operational tradeoffs:** Tool output can contain misleading instructions or malformed data. Validate arguments, observations and completion criteria at the application boundary.
- **Calculation:** At baseline, iterations is 4 and calls per iteration is 8. The result is 32.00 maximum tool calls. Doubling iterations gives 64.00; doubling calls per iteration gives 64.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is iterations. The second quantity is calls per iteration.

## Try it

1. Press play at the defaults. With Iterations = 4, Calls per iteration = 8, the maximum tool calls reading is 32.
2. Double iterations. The result becomes 64.00 maximum tool calls.
3. Restore iterations and double calls per iteration. The result becomes 64.00 maximum tool calls.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


