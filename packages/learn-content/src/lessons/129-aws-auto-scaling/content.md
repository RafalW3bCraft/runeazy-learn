## Overview

An EC2 Auto Scaling group keeps a fleet of instances at the size its policies ask for. A target tracking policy chooses a metric, such as the group's average CPU, and a target value, and adds or removes instances to stay near it. Here a web service runs behind a load balancer at 600 requests a second, each instance serving 100 a second at full CPU, when traffic suddenly jumps to 1,500. You choose the CPU target, whether the instances publish detailed one-minute metrics, and whether the group keeps a warm pool. The request rates and boot times are this example's.

## How it works

- **Target tracking works like a thermostat:** AWS compares target tracking to a thermostat: with a target of 50% average CPU, the policy adds instances when the group runs hotter and removes them when it runs cooler, scaling in more gradually than out. The metric must rise and fall in proportion to the number of instances.
- **Capacity rounds up:** the policy works out how many instances would bring the metric back to target and rounds up, since it cannot add half an instance. At 1,500 requests a second and 50 per instance at 50% CPU, the group goes from 12 to 30.
- **Metrics decide how soon it notices:** EC2 publishes CPU metrics every five minutes by default, every minute with detailed monitoring, which AWS recommends for target tracking. In this model the policy reacts after one metric period: 5 minutes or 1.
- **New instances take time to serve:** a new instance has to launch and start the app before it serves, and is not counted in the group's metrics until its warmup ends; AWS suggests 300 seconds as a starting warmup. Here a cold instance serves after 4 minutes, so with five-minute metrics the group is short for 9 minutes, dropping 300 requests a second.
- **A warm pool shortens the wait:** a warm pool keeps pre-initialised instances, for example stopped, ready to join the group, to cut scale-out latency for apps with long boots. Here they serve after 1 minute; with detailed monitoring too, the gap shrinks to 2 minutes.
- **A higher target leaves less headroom:** a 70% target runs 9 instances instead of 12 at normal load, but the jump then meets less spare capacity: 600 requests a second are dropped while the group catches up, against 300 at 50%.

## Try it

1. Press play at the defaults: a 50% target, basic five-minute metrics, no warm pool. **Minutes short** reads 9 and **Dropped per second** 300.
2. Switch on **Detailed monitoring**. The policy sees the jump after one minute. **Minutes short** reads 5.
3. Switch on **Warm pool**. New instances serve after a minute. **Minutes short** reads 2.
4. Set **Target CPU** to 70%. Normal load runs on 9 instances instead of 12, so the jump finds less room. **Dropped per second** reads 600.

## Sources

- [Target tracking scaling policies for Amazon EC2 Auto Scaling (AWS docs)](https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html): the thermostat comparison and the 50% CPU example; the metric must change in proportion to the number of instances; capacity is rounded up when adding; scale-in is more gradual; EC2 metrics are published every five minutes by default and every minute with detailed monitoring, which AWS recommends; an instance is not counted in the group's metrics until its warmup expires
- [Set the default instance warmup for an Auto Scaling group (AWS docs)](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html): warmup keeps new instances out of the aggregated metrics; it is not enabled by default; start with 300 seconds if unsure
- [Decrease latency for applications with long boot times using warm pools (AWS docs)](https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-warm-pools.html): pre-initialised instances in a warm pool, kept Stopped, Running or Hibernated; stopped instances cost only their volumes and Elastic IP addresses
- [What is Amazon EC2 Auto Scaling? (AWS docs)](https://docs.aws.amazon.com/autoscaling/ec2/userguide/what-is-amazon-ec2-auto-scaling.html): Auto Scaling groups, desired capacity and scaling policies
