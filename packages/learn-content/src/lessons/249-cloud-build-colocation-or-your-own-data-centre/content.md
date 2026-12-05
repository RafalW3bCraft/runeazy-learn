## Overview

A cloud operator can rent colocation capacity or build a facility. The decision includes power delivery, cooling, physical security, connectivity, expansion and operational staffing. Owning servers does not mean every supporting facility capability is already available.

## How it works

- **Mechanism:** Separate IT load from the facility power needed to support it. A rack or suite allocation must cover the contracted measurement boundary and leave operating headroom. The experiment uses an illustrative PUE multiplier to show why server-nameplate totals and usable facility capacity are different quantities.
- **Worked example:** A forty-kilowatt facility allocation supports twenty kilowatts of IT load at an illustrative PUE of 1.5, leaving ten kilowatts. Thirty kilowatts of IT load would demand forty-five facility kilowatts and exceed the original allocation.
- **Operational decisions:** Compare delivery lead times, expansion rights, connectivity options, redundancy and service contracts as well as cost. Verify which party operates power and cooling equipment. The remaining-power counter checks one constraint only; it cannot choose a site or establish total cost without real local requirements and measurements.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
allocation: 40 kW facility power
planned-IT: 20 kW
illustrative-PUE: 1.5
facility-demand: 30 kW
remaining-headroom: 10 kW
```

## Try it

1. Press play at the defaults. With Allocated facility power = 40 kW, Planned IT load = 20 kW, Illustrative PUE = 1.5, the Remaining facility kW reading is 10.
2. Plan thirty kilowatts of IT load. With Allocated facility power = 40 kW, Planned IT load = 30 kW, Illustrative PUE = 1.5, the Remaining facility kW reading is 0.
3. Increase the facility allocation to sixty kilowatts. With Allocated facility power = 60 kW, Planned IT load = 30 kW, Illustrative PUE = 1.5, the Remaining facility kW reading is 15.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Open Compute Project: Data Center Facility](https://www.opencompute.org/projects/data-center-facility)
