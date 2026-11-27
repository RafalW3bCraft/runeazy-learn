## Overview

A placement service finds hosts that satisfy a VM request. Memory, CPU, locality, affinity and device requirements can constrain the choice.

## How it works

- **Worked example:** The example has 40 GiB available and each VM requests eight GiB. Five VMs fit under this single-resource model.
- **Operational tradeoffs:** Total cluster capacity can hide fragmentation across hosts. Production placement checks every required resource and failure domain.
- **Calculation:** At baseline, available memory gib is 40 and vm memory gib is 8. The result is 5.00 VM slots. Doubling available memory gib gives 10.00; doubling vm memory gib gives 2.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is available memory gib. The second quantity is vm memory gib.

## Try it

1. Press play at the defaults. With Available memory GiB = 40, VM memory GiB = 8, the VM slots reading is 5.
2. Double available memory gib. The result becomes 10.00 VM slots.
3. Restore available memory gib and double vm memory gib. The result becomes 2.00 VM slots.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


