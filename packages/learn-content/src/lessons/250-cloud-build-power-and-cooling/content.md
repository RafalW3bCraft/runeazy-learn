## Overview

Servers convert electrical work into heat that the facility must remove. Power delivery and cooling set hard limits on density and expansion. An efficient server still needs a facility able to carry its demand during normal operation and planned failure conditions.

## How it works

- **Mechanism:** PUE compares total facility energy with IT equipment energy over a matching boundary and interval. For a steady illustrative load it can relate IT kilowatts to facility kilowatts. It is not a workload-efficiency score, and multiplying instantaneous values does not replace properly measured period energy.
- **Worked example:** Forty kilowatts of IT load at PUE 1.5 corresponds to sixty kilowatts of facility power. The twenty-kilowatt difference includes supporting infrastructure. PUE describes an energy ratio over a consistent measurement boundary and period; these steady-load numbers are illustrative.
- **Operational decisions:** Plan redundant power paths, cooling capacity and operating headroom for the actual rack mix. Consider airflow, liquid-cooling requirements and maintenance conditions. Measure useful work per unit energy separately from PUE, because improving facility overhead alone does not prove the application uses energy effectively.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
IT-load = 40 kW
illustrative-steady-PUE = 1.5
facility-load = 60 kW
supporting-overhead = 20 kW
```

## Try it

1. Press play at the defaults. With IT load = 40 kW, Illustrative PUE = 1.5, the Facility kW reading is 60.
2. Use a PUE of 1.2 with the same IT load. With IT load = 40 kW, Illustrative PUE = 1.2, the Facility kW reading is 48.
3. Double IT load with PUE 1.5. With IT load = 80 kW, Illustrative PUE = 1.5, the Facility kW reading is 120.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [US Department of Energy: Energy Efficiency in Data Centers](https://www.energy.gov/cmei/femp/energy-efficiency-data-centers)
