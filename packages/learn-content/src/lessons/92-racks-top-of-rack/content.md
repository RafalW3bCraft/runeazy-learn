## Overview

Servers connect to access switches that aggregate traffic toward the fabric. A rack can have more server-facing capacity than uplink capacity.

## How it works

- **Worked example:** Forty units of potential server traffic sharing eight units of uplink create a five to one oversubscription ratio.
- **Operational tradeoffs:** Oversubscription is a capacity ratio. Actual congestion depends on concurrent traffic and whether communication stays within the rack.
- **Calculation:** At baseline, server capacity is 40 and uplink capacity is 8. The result is 5.00 oversubscription ratio. Doubling server capacity gives 10.00; doubling uplink capacity gives 2.50.
- **Model scope:** This experiment isolates the relationship described in the worked example. Values are illustrative and require workload measurements before operational use.

## Controls

The first quantity is server capacity. The second quantity is uplink capacity.

## Try it

1. Press play at the defaults. With Server capacity = 40, Uplink capacity = 8, the oversubscription ratio reading is 5.
2. Double server capacity. The result becomes 10.00 oversubscription ratio.
3. Restore server capacity and double uplink capacity. The result becomes 2.50 oversubscription ratio.

## Model limits

Illustrative arithmetic model with assumptions explained in the worked example.


