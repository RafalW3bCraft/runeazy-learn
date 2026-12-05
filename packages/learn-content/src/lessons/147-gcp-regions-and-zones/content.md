## Overview

Google Cloud regions contain zones used by zonal resources. Regional placement and multi-zone replicas can reduce the effect of a single zonal failure.

## How it works

- **Request and resource flow:** Place one workload replica in each modeled zone and send requests through a surviving entry point. A zone outage removes the replica assigned to that zone. Subtract failed domains from the placement count to see how many replicas remain available under the example assumptions.
- **Worked calculation:** The example uses zones = 3 and failed zones = 1. The displayed surviving replicas is 2.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Verify location scope for every dependency, including disks and databases. Selecting a region alone does not distribute a zonal VM across zones. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses zones = 3 and failed zones = 1. The displayed surviving replicas is 2.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Verify location scope for every dependency, including disks and databases. Selecting a region alone does not distribute a zonal VM across zones.

## Try it

1. Press play at the defaults and inspect the displayed result. With Zones = 3, Failed zones = 1, the surviving replicas reading is 2.
2. Double zones. The model reports 5.00 for surviving replicas.
3. Restore zones and double failed zones. The model reports 1.00 for surviving replicas.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Regions and zones (Google Cloud docs)](https://cloud.google.com/compute/docs/regions-zones)
