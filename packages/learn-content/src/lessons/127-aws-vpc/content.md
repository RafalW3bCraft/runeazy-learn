## Overview

An Amazon VPC contains subnets, route tables and network controls. Subnets belong to individual availability zones and security groups filter traffic for associated resources.

## How it works

- **Request and resource flow:** An application produces an inner packet, the network adds forwarding headers, and the physical link carries the outer packet. Each header consumes part of the available packet size. Subtract overhead from the link budget to find the payload size that fits without exceeding that modeled boundary.
- **Worked calculation:** The example uses packet budget bytes = 1500 and header bytes = 50. The displayed payload bytes is 1450.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.
- **Operating the service:** A route to an internet gateway alone does not establish public connectivity for every instance. Check addressing, routing and security group rules together. Check the documented configuration for the chosen region and deployment mode.
- **Model assumptions:** The stage uses a small illustrative workload to isolate the relationship between the two controls. Provider quotas, pricing, latency and failure behavior depend on service configuration and need separate measurement. The linked documentation describes the actual service boundary.

## Worked calculation

The example uses packet budget bytes = 1500 and header bytes = 50. The displayed payload bytes is 1450.00. The arithmetic rule is max(0,x-y), where x is the first control and y is the second. Keep the workload fixed when comparing configurations.

## Operating the service

A route to an internet gateway alone does not establish public connectivity for every instance. Check addressing, routing and security group rules together.

## Try it

1. Press play at the defaults and inspect the displayed result. With Packet budget bytes = 1500, Header bytes = 50, the payload bytes reading is 1450.
2. Double packet budget bytes. The model reports 2950.00 for payload bytes.
3. Restore packet budget bytes and double header bytes. The model reports 1400.00 for payload bytes.

## Model assumptions

The live calculation isolates two quantities. Timing, billing, policy evaluation and full provider service behavior require the documented configuration and workload measurements.

## Sources

- [What is Amazon VPC? (AWS docs)](https://docs.aws.amazon.com/vpc/latest/userguide/what-is-amazon-vpc.html)
