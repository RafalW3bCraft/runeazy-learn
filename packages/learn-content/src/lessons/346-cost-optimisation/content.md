## Overview

A cloud bill is a list of meters: VM hours, disk and object storage by the GB-month, and data leaving the network by the GB. Cost optimisation is matching each meter to the work it serves without hurting reliability. On a Kubernetes cluster the biggest lever is usually compute, and it is driven by what pods request, not what they use. Here 96 checkout pods each use 300m of CPU at the 90th percentile but request 1000m. Costs are shown as an index, 100 for one on-demand node for a month, because real prices vary by provider, region and machine type.

## How it works

- **Rightsize from measured use:** The scheduler reserves each pod’s request, so 96 pods at 1000m fill 12 nodes of 8 vCPU while only 30% of their CPU is used. The Vertical Pod Autoscaler’s recommender reads usage history and targets a high percentile plus a safety margin: 300m plus 15% gives 350m. At 350m the same pods fit on 5 nodes at 72% use, and the cost index falls from 1200 to 500.
- **Spot for work that can be interrupted:** Spot VMs are spare capacity sold at a deep discount that the provider can reclaim at any time. Google Cloud allows a best-effort 30 seconds to shut down, AWS a two-minute notice. This example prices a spot node at 30% of on-demand. Stateless replicas behind a load balancer tolerate it; with half the 5 nodes on spot, rounded down to 2, the index is 360, 70% below where it started.
- **Commit to the floor you always run:** AWS Savings Plans and Google Cloud committed use discounts trade a one or three year commitment for a lower rate. Commit only to the capacity that runs every hour of the year, after rightsizing, or the commitment locks in today’s waste.
- **Storage and egress, the quiet line items:** Object storage lifecycle rules move objects to cheaper, slower classes as they age and delete them at the end of retention; S3 Standard-IA bills each object for at least 30 days and 128 KB. Data leaving the cloud is billed per GB, and on AWS so is traffic between availability zones, so a CDN and zone-aware routing cut bills that no VM change touches.

## Try it

1. Press play at the defaults: 1000m CPU request per pod, no spot. Shoppers’ requests land on on-demand nodes, Prometheus scrapes CPU use and Kubernetes asks it for the p90. **Cost index** reads 1200 and **CPU used** reads 30.
2. Set **CPU request per pod** to 350m and keep **Spot share** at 0%. **On-demand nodes** drops to 5 and **Cost index** to 500, with the same traffic served.
3. Set **Spot share** to 50% and keep **CPU request per pod** at 350m. **Spot nodes** reads 2 and **Cost index** 360; the provider preempts a spot VM and the autoscaler replaces it.

## Sources

- [Vertical Pod Autoscaler Flags (kubernetes/autoscaler)](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/docs/flags.md): recommender defaults target-cpu-percentile 0.9, recommendation-margin-fraction 0.15, CPU histogram decay half-life 24h
- [VPA API types.go (kubernetes/autoscaler)](https://github.com/kubernetes/autoscaler/blob/master/vertical-pod-autoscaler/pkg/apis/autoscaling.k8s.io/v1/types.go): update modes Off, Initial, Recreate, InPlaceOrRecreate (Auto deprecated); Target, LowerBound and UpperBound
- [Cluster Autoscaler FAQ](https://github.com/kubernetes/autoscaler/blob/master/cluster-autoscaler/FAQ.md): scale up for unschedulable pods; scale down when requests stay under 50% of allocatable for 10 minutes and pods can move
- [Resource Management for Pods and Containers (Kubernetes docs)](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/): scheduler places pods by summed requests; CPU requests weight contention, CPU limits throttle; memory over the limit may be OOM-killed
- [Spot VMs (Google Cloud Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/spot): preemption at any time, best-effort shutdown of up to 30 seconds, optional 120 s notice, no maximum runtime, up to 91% discounts
- [Spot VMs (GKE docs)](https://docs.cloud.google.com/kubernetes-engine/docs/concepts/spot-vms): cloud.google.com/gke-spot=true node label; 30-second graceful shutdown after the notice, 15 seconds for regular pods
- [Spot Instance interruption notices (Amazon EC2 User Guide)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/spot-instance-termination-notices.html): two-minute warning before a Spot Instance is stopped or terminated
- [Understanding and managing Amazon S3 storage classes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html): Standard-IA has a 30-day minimum storage duration and 128 KB minimum billable size
- [Transitioning objects using Amazon S3 Lifecycle](https://docs.aws.amazon.com/AmazonS3/latest/userguide/lifecycle-transition-general-considerations.html): lifecycle transitions from Standard to IA and archive classes
- [Understanding data transfer charges (AWS CUR User Guide)](https://docs.aws.amazon.com/cur/latest/userguide/cur-data-transfers-charges.html): traffic between Availability Zones is charged inbound and outbound for each resource, with service exceptions
- [Savings Plans FAQ (AWS)](https://aws.amazon.com/savingsplans/faq/): commitment to a $/hour amount of usage for a one- or three-year term
- [Committed use discounts overview (Google Cloud)](https://docs.cloud.google.com/compute/docs/instances/committed-use-discounts-overview): discounted prices for 1-year or 3-year commitments
