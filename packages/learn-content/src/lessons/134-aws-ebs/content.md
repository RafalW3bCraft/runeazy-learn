## Overview

Amazon EBS provides block volumes that you attach to EC2 instances. A General Purpose SSD volume is limited in IOPS, input/output operations per second, and the two generations set that limit differently: gp2 ties it to the volume's size and adds a bucket of I/O credits for bursts, while gp3 gives every volume the same sustained rate. Here a reporting database runs a steady job of 16 KiB operations on one volume. You choose the volume type, its size and the IOPS the job asks for. The job and its operation size are this example's; the model cuts to the baseline the moment the bucket empties, keeps gp3 at its included 3,000 IOPS, and leaves out throughput limits and the instance's own EBS limits.

## How it works

- **Baseline follows size on gp2:** a gp2 volume gets 3 IOPS per GiB, never less than 100 or more than 16,000. A 100 GiB volume has a baseline of 300 IOPS; 1,000 GiB gives 3,000.
- **Small gp2 volumes can burst:** a gp2 volume with a baseline under 3,000 IOPS can burst to 3,000 IOPS by spending I/O credits. Each volume starts with 5.4 million credits, which is also the most it can hold.
- **Credits drain at the rate above baseline:** while bursting, the volume earns nothing and spends credits at burst IOPS minus baseline IOPS. 1,500 IOPS on a 300 IOPS baseline spends 1,200 a second, so 5.4 million last 4,500 seconds, 75 minutes.
- **An empty bucket means baseline:** when the credits are gone, I/O is throttled to the baseline: the job gets 300 IOPS, 1,200 short. Credits return at 3 per GiB per second only while demand is at or below the baseline; an idle 100 GiB volume needs 5 hours to refill.
- **A gp3 volume does not burst:** gp3 sustains 3,000 IOPS and 125 MiB/s at any size, with no credits. More can be provisioned without adding storage: up to 80,000 IOPS at 500 IOPS per GiB.
- **Elastic Volumes change a live volume:** you can change the type, raise the size or adjust the performance of an attached volume without detaching it. Size can only go up, and a volume can be modified up to four times in a rolling 24 hours.

## Try it

1. Press play at the defaults: a gp2 volume of 100 GiB and a job asking for 1,500 IOPS. **Burst lasts** reads 75 min; after that **Sustained IOPS** is 300 and **IOPS short** 1200.
2. Set **Workload** to 3,000. **Burst lasts** drops to 33.3 min and **IOPS short** rises to 2700.
3. Set **Volume size** to 1,000 GiB. **Baseline IOPS** reads 3000 and **IOPS short** 0.
4. Set **Volume size** back to 100 GiB and **Volume type** to gp3. **Sustained IOPS** reads 3000 and **IOPS short** 0.

## Sources

- [Amazon EBS General Purpose SSD volumes (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/general-purpose.html): gp2 baseline of 3 IOPS per GiB from 100 to 16,000; burst to 3,000 IOPS on I/O credits; bucket and initial balance of 5.4 million; burst duration formula and table; gp3 baseline of 3,000 IOPS and 125 MiB/s, up to 80,000 IOPS and 2,000 MiB/s, no burst
- [Amazon EBS I/O characteristics and monitoring (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-io-characteristics.html): what counts as one I/O; a depleted gp2 bucket throttles I/O to the baseline; driving more IOPS than a volume has raises latency
- [Amazon CloudWatch metrics for Amazon EBS (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/using_cloudwatch_ebs.html): BurstBalance is the percentage of I/O credits left, reported for gp2, st1 and sc1 volumes only
- [Modify an Amazon EBS volume using Elastic Volumes operations (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-modify-volume.html): change type, size and performance without detaching; size cannot decrease; up to four modifications in a rolling 24 hours; gp2 to gp3 keeps the higher of the source performance and the gp3 baseline
- [Monitor the progress of Amazon EBS volume modifications (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/monitoring-volume-modifications.html): the modifying, optimizing and completed states
- [Amazon EBS volumes (Amazon EBS docs)](https://docs.aws.amazon.com/ebs/latest/userguide/ebs-volumes.html): a volume attaches to an instance in the same Availability Zone and persists independently of it
