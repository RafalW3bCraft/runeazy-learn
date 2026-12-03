## Overview

Cloud bills surprise people because the price of a server-hour depends on how you buy it, and because idle servers cost as much as busy ones. This lesson takes one month of a typical workload: a steady base, a daytime peak, nightly batch jobs and development servers. It applies three common choices, committing to the steady part, running batch on Spot capacity and stopping what nobody is using, and measures the bill against buying everything On-Demand.

## How it works

- **On-Demand:** pay by the second for exactly what runs, with no commitment. EC2 bills Linux instances per second with a 60-second minimum. It is the most flexible price and the most expensive.
- **Commitments:** a Savings Plan trades a one- or three-year commitment to a fixed amount of usage per hour for lower prices; AWS quotes up to 72% off. It suits the base load that runs all the time. This model assumes 50% off.
- **Spot:** spare EC2 capacity sold at a discount, AWS says up to 90%, but AWS can take it back with a two-minute warning. It suits work that can stop and resume, like batch jobs that checkpoint. This model assumes 70% off.
- **Turning things off:** idle servers bill like busy ones. Ten development servers needed 50 hours a week but left on all month are 26% of this bill.
- **Know where it goes:** the bill only falls where you look. Each category here has a different fix, and the biggest saving depends on the shape of the workload.
- **Owning at steady scale:** for large, steady workloads, owning hardware can cost less than any cloud price. 37signals spent $3.2 million on cloud in 2022 and estimated saving about $7 million over five years by moving to its own servers.

## Try it

1. Press play at the defaults: everything On-Demand, dev servers always on. **Bill vs all On-Demand** reads 100% and **Dev servers share** 26%.
2. Set **Dev servers** to stopped outside 50 h a week. **Bill vs all On-Demand** falls to 82%.
3. Set **Base servers** to Savings Plan. **Bill vs all On-Demand** falls to 55%.
4. Set **Batch servers** to Spot. **Bill vs all On-Demand** reads 46% and **Can be interrupted** yes, 2 min notice.
5. Set **Dev servers** to always on. **Bill vs all On-Demand** rises to 65% and **Dev servers share** to 40%.
6. Set **Batch servers** to On-Demand. **Bill vs all On-Demand** reads 74%.

## Model limits

The discounts are assumptions, 50% for the Savings Plan and 70% for Spot, against AWS's "up to" 72% and 90%; real discounts depend on term, payment option, instance type, region and the Spot market. The workload is fixed: the Savings Plan always matches the base exactly, Spot is always available, and interruptions cost nothing. Storage, data transfer and support, often large parts of real bills, are not modelled.

## Sources

- [AWS: Savings Plans pricing](https://aws.amazon.com/savingsplans/compute-pricing/): commitment to a consistent amount of usage ($/hour) for a 1 or 3 year term; Compute Savings Plans up to 66% off; EC2 Instance Savings Plans up to 72% off
- [AWS: Amazon EC2 Spot Instances](https://aws.amazon.com/ec2/spot/): run fault-tolerant workloads for up to 90% off On-Demand prices
- [Amazon EC2 User Guide: Spot Instance interruption notices](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/spot-instance-termination-notices.html): a warning issued two minutes before EC2 stops or terminates a Spot Instance
- [AWS: Announcing Amazon EC2 per second billing (2017)](https://aws.amazon.com/about-aws/whats-new/2017/10/announcing-amazon-ec2-per-second-billing/): one-second increments with a 60-second minimum
- [David Heinemeier Hansson: We stand to save $7m over five years from our cloud exit (2023)](https://world.hey.com/dhh/we-stand-to-save-7m-over-five-years-from-our-cloud-exit-53996caa): $3.2m on cloud in 2022, just under $1m of it for 8 PB in S3; about $600,000 of Dell servers amortised over five years; about $840,000 a year for everything against $2.3m in the cloud
