## Overview

Amazon EC2 rents virtual servers, instances, whose instance type sets their vCPUs and other resources. The T family is burstable: a T instance has a baseline CPU level it can run at forever, and earns CPU credits while below it to spend above it. Here a web app runs on one instance all day at a steady CPU demand, starting with the full balance it accrued overnight. You choose the instance type, the app's CPU demand and whether the instance is in unlimited mode, the default for T3. The demand is this example's.

## How it works

- **Instance types fix the vCPUs:** every instance type has a fixed number of vCPUs; t3.micro, t3.large and m5.large each have 2. An m5.large is fixed performance: both vCPUs can run flat out all day with no credits involved.
- **Burstable instances earn CPU credits:** one CPU credit is one vCPU at 100% for one minute. A t3.micro earns 12 credits an hour, its baseline of 10% per vCPU, and accrues at most 288, a day's earnings; a t3.large earns 36 and accrues at most 864. T3 instances get no launch credits.
- **Spending above the baseline drains them:** credits spent per minute are vCPUs times utilisation. At 40% CPU a t3.micro spends 2 x 40% x 60 = 48 credits an hour while earning 12, so a full balance of 288 lasts 8 hours.
- **Standard mode falls back to the baseline:** in standard mode, an instance running low on credits has its CPU gradually lowered to the baseline. After 8 hours the t3.micro gives the app 10% when it asks for 40%.
- **Unlimited mode bills the average above it:** in unlimited mode the instance keeps bursting on surplus credits, and if its average CPU over 24 hours exceeds the baseline the extra is billed per vCPU-hour: (40% - 10%) x 2 vCPUs x 24 hours = 14.4 vCPU-hours a day.
- **Steady high CPU wants a fixed instance:** a t3.large's 30% baseline makes 40% last 72 hours from full, and an m5.large needs no credits at all. AWS puts the break-even between an unlimited t3.large and an m5.large at 42.5% average CPU.

## Try it

1. Press play at the defaults: a t3.micro in unlimited mode, the app at 40% CPU. **Balance lasts** reads 8 h, **CPU at end of day** 40% and **Extra vCPU-hours a day** 14.4.
2. Switch off **Unlimited mode**. The balance still lasts 8 hours, then CPU falls to the baseline. **CPU at end of day** reads 10% and **Extra vCPU-hours a day** 0.
3. Set **Instance type** to t3.large. Its 30% baseline earns 36 credits an hour against 48 spent. **Balance lasts** reads 72 h and **CPU at end of day** 40%.
4. Set **Instance type** to m5.large. There are no credits to run out. **CPU at end of day** reads 40% and **Extra vCPU-hours a day** 0.

## Sources

- [Burstable performance instances (Amazon EC2 docs)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances.html): T instances give a baseline CPU with the ability to burst above it
- [Key concepts for burstable performance instances (Amazon EC2 docs)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html): 1 CPU credit = 1 vCPU x 100% x 1 minute; credits spent per minute = vCPUs x utilisation x 1 minute; the credit table: t3.micro earns 12 an hour, accrues 288, 2 vCPUs, 10% baseline; t3.large 36, 864, 2 vCPUs, 30%; launch credits are only for T2 in standard mode
- [Standard mode for burstable performance instances (Amazon EC2 docs)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-standard-mode.html): an instance running low on accrued credits has its CPU gradually lowered to the baseline; T3 credit balances persist for seven days after a stop
- [Unlimited mode concepts for burstable instances (Amazon EC2 docs)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-unlimited-mode-concepts.html): T3 instances launch in unlimited mode by default; if average CPU over 24 hours exceeds the baseline, the extra is billed at a flat rate per vCPU-hour; the breakeven CPU usage between a t3.large and an m5.large is 42.5%; bursting at 100% non-stop costs about 1.5 times the equivalent M5
- [What is Amazon EC2? (AWS docs)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/concepts.html): instances, instance types and AMIs
