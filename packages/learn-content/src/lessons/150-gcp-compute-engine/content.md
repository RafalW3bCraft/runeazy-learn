## Overview

Compute Engine runs VMs configured with machine types, images, disks and network interfaces. Managed instance groups can maintain sets of similar instances.

## How it works

- **Request and resource flow:** A launch request creates an instance from its configured image and resources. The instance runs for a measured interval and accumulates instance-hours. Multiplying instance count by duration makes the resource meter visible while the application sends work through the deployed instances.
- **Worked calculation:** The example uses instances = 4 and running hours = 8. The displayed instance-hours is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Choose service accounts and attached storage deliberately. VM replacement needs an image and startup process that recreates application state correctly. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses instances = 4 and running hours = 8. The displayed instance-hours is 32.00. The arithmetic rule is x*y, where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Choose service accounts and attached storage deliberately. VM replacement needs an image and startup process that recreates application state correctly.

## Try it

1. Press play at the defaults and inspect the displayed result. With Instances = 4, Running hours = 8, the instance-hours reading is 32.
2. Double instances. The model reports 64.00 for instance-hours.
3. Restore instances and double running hours. The model reports 64.00 for instance-hours.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [Compute Engine overview (Google Cloud docs)](https://cloud.google.com/compute/docs/overview)
