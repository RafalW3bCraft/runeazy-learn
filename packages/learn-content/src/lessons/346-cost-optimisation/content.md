## Overview

A cloud bill is a list of meters: VM hours, disk and object storage by the GB-month, and data leaving the network by the GB. Cost optimisation is matching each meter to the work it serves without hurting reliability. On a Kubernetes cluster the biggest lever is usually compute, and it is driven by what pods request, not what they use. Here 96 checkout pods each use 300m of CPU at the 90th percentile but request 1000m. Costs are shown as an index, 100 for one on-demand node for a month, because real prices vary by provider, region and machine type.

## How it works

- **Rightsize from measured use:** The scheduler reserves each pod’s request, so 96 pods at 1000m fill 12 nodes of 8 vCPU while only 30% of their CPU is used. The Vertical Pod Autoscaler’s recommender reads usage history and targets a high percentile plus a safety margin: 300m plus 15% gives 350m. At 350m the same pods fit on 5 nodes at 72% use, and the cost index falls from 1200 to 500.
- **Spot for work that can be interrupted:** Spot VMs are spare capacity sold at a deep discount that the provider can reclaim at any time. Google Cloud gives a 30-second preemption notice, AWS two minutes. This example prices a spot node at 30% of on-demand. Stateless replicas behind a load balancer tolerate it; with half the 5 nodes on spot, rounded down to 2, the index is 360, 70% below where it started.
- **Commit to the floor you always run:** AWS Savings Plans and Google Cloud committed use discounts trade a one or three year commitment for a lower rate. Commit only to the capacity that runs every hour of the year, after rightsizing, or the commitment locks in today’s waste.
- **Storage and egress, the quiet line items:** Object storage lifecycle rules move objects to cheaper, slower classes as they age and delete them at the end of retention; Amazon S3 requires 30 days in Standard before a transition to Standard-IA. Data leaving the cloud is billed per GB, and on AWS so is traffic between availability zones, so a CDN and zone-aware routing cut bills that no VM change touches.

## Try it

1. Press play at the defaults: 1000m CPU request per pod, no spot. Shoppers’ requests land on on-demand nodes, Prometheus scrapes CPU use and Kubernetes asks it for the p90. **Cost index** reads 1200 and **CPU used** reads 30.
2. Set **CPU request per pod** to 350m and keep **Spot share** at 0%. **On-demand nodes** drops to 5 and **Cost index** to 500, with the same traffic served.
3. Set **Spot share** to 50% and keep **CPU request per pod** at 350m. **Spot nodes** reads 2 and **Cost index** 360; the provider preempts a spot VM and the autoscaler replaces it.

## Sources

- [Kubernetes autoscaler: Vertical Pod Autoscaler](https://github.com/kubernetes/autoscaler/tree/master/vertical-pod-autoscaler)
- [Kubernetes: resource management for pods and containers](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)
- [Google Cloud: Spot VMs](https://cloud.google.com/compute/docs/instances/spot)
- [AWS: Spot Instance interruption notices](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/spot-instance-termination-notices.html)
- [Amazon S3: lifecycle transition constraints](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-transition-general-considerations.html)
