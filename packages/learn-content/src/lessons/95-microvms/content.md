## Overview

A microVM uses a small virtual device surface to run isolated workloads. Firecracker uses KVM and a deliberately limited device model.

## How it works

- **Worked example:** The startup estimate adds VMM initialization and guest initialization. Forty and eight milliseconds yield 48 milliseconds for this invented workload.
- **Operational tradeoffs:** Boot time depends on hardware, guest image and measurement definition. A small device model limits supported guest features.
- **Calculation:** At baseline, vmm startup ms is 40 and guest startup ms is 8. The result is 48.00 startup ms. Doubling vmm startup ms gives 88.00; doubling guest startup ms gives 56.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is vmm startup ms. The second quantity is guest startup ms.

## Try it

1. Press play at the defaults. With VMM startup ms = 40, Guest startup ms = 8, the startup ms reading is 48.
2. Double vmm startup ms. The result becomes 88.00 startup ms.
3. Restore vmm startup ms and double guest startup ms. The result becomes 56.00 startup ms.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


