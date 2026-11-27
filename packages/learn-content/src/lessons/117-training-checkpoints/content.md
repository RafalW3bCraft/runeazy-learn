## Overview

A checkpoint stores enough state to resume training after failure. Consistent recovery can require model, optimizer, scheduler and data position state.

## How it works

- **Worked example:** With uniformly timed failures, a forty minute interval loses twenty minutes of work on average. Eight minutes to restore produces 28 minutes of modeled recovery overhead.
- **Operational tradeoffs:** Frequent checkpoints consume bandwidth and storage. Asynchronous saving still needs a consistent snapshot and verified recovery path.
- **Calculation:** At baseline, checkpoint interval minutes is 40 and restore minutes is 8. The result is 28.00 expected lost minutes. Doubling checkpoint interval minutes gives 48.00; doubling restore minutes gives 36.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is checkpoint interval minutes. The second quantity is restore minutes.

## Try it

1. Press play at the defaults. With Checkpoint interval minutes = 40, Restore minutes = 8, the expected lost minutes reading is 28.
2. Double checkpoint interval minutes. The result becomes 48.00 expected lost minutes.
3. Restore checkpoint interval minutes and double restore minutes. The result becomes 36.00 expected lost minutes.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


