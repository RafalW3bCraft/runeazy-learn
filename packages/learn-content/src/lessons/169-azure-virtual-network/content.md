## Overview

Azure Virtual Network provides private addressing, subnets and connectivity for Azure resources. Network security groups and routes determine allowed traffic paths.

## How it works

- **Request and resource flow:** An application produces an inner packet, the network adds forwarding headers, and the physical link carries the outer packet. Each header consumes part of the available packet size. Subtract overhead from the link budget to find the payload size that fits without exceeding that modeled boundary.
- **Worked calculation:** The example uses packet budget bytes = 1500 and header bytes = 50. The displayed payload bytes is 1450.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** Address space planning matters for peering and hybrid connectivity. The packet budget exercise explains overhead beneath the logical network. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses packet budget bytes = 1500 and header bytes = 50. The displayed payload bytes is 1450.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

Address space planning matters for peering and hybrid connectivity. The packet budget exercise explains overhead beneath the logical network.

## Try it

1. Press play at the defaults and inspect the displayed result. With Packet budget bytes = 1500, Header bytes = 50, the payload bytes reading is 1450.
2. Double packet budget bytes. The model reports 2950.00 for payload bytes.
3. Restore packet budget bytes and double header bytes. The model reports 1400.00 for payload bytes.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Azure Virtual Network? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview)
