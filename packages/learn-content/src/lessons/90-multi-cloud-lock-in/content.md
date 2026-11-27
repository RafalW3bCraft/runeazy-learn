## Overview

Using several cloud providers introduces choices about portability, resilience and operations. Dependencies include APIs, identity, data formats and deployment tooling.

## How it works

- **Worked example:** Migration effort combines application adaptation and data movement work. Forty adaptation units plus eight data units give a 48 unit planning estimate.
- **Operational tradeoffs:** Common interfaces can improve portability while limiting access to specialized services. Independent failure paths need testing.
- **Calculation:** At baseline, adaptation work is 40 and data movement work is 8. The result is 48.00 migration work units. Doubling adaptation work gives 88.00; doubling data movement work gives 56.00.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is adaptation work. The second quantity is data movement work.

## Try it

1. Press play at the defaults. With Adaptation work = 40, Data movement work = 8, the migration work units reading is 48.
2. Double adaptation work. The result becomes 88.00 migration work units.
3. Restore adaptation work and double data movement work. The result becomes 56.00 migration work units.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


