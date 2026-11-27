## Overview

Data parallelism replicates a model across batches, tensor parallelism splits operations and pipeline parallelism assigns layers to stages.

## How it works

- **Worked example:** The lab evenly shards forty GiB of parameter storage across eight tensor ranks. Each rank holds five GiB of parameters in this ideal split.
- **Operational tradeoffs:** Optimizer state, gradients, activations and communication add memory. Data parallel replication alone does not divide parameter storage per replica.
- **Calculation:** At baseline, parameters gib is 40 and tensor ranks is 8. The result is 5.00 parameter GiB per rank. Doubling parameters gib gives 10.00; doubling tensor ranks gives 2.50.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is parameters gib. The second quantity is tensor ranks.

## Try it

1. Press play at the defaults. With Parameters GiB = 40, Tensor ranks = 8, the parameter GiB per rank reading is 5.
2. Double parameters gib. The result becomes 10.00 parameter GiB per rank.
3. Restore parameters gib and double tensor ranks. The result becomes 2.50 parameter GiB per rank.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


