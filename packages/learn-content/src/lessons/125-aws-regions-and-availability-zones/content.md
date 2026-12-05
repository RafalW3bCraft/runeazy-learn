## Overview

An AWS Region is a separate geographic area made of at least three Availability Zones: isolated locations, each one or more discrete data centres with their own power, networking and connectivity. Spreading a service across zones protects it from losing one, but only if the zones that are left can carry the load. Here a load-balanced HTTPS service in eu-west-1 must serve a peak of 600 requests a second, and each instance handles 100 a second at the level it was load-tested to. You choose two or three zones, whether to size for peak alone or to survive losing a zone, and whether one zone is impaired. The request rates are this example's.

## How it works

- **Regions and Availability Zones:** a Region contains at least three isolated Availability Zones, physically separate so that a fire or flood affects only one. An Auto Scaling group places instances in every zone it is given, and the load balancer sends traffic to the healthy ones.
- **AZ IDs name the same place:** an AZ code such as eu-west-1a is a name; in the oldest Regions, for accounts created before November 2025, AWS maps codes to physical zones independently per account. An AZ ID such as euw1-az1 is the same physical location in every account, so plan placement across accounts by ID.
- **A failed zone takes its instances:** when a zone is impaired its instances start failing health checks and the load balancer shifts traffic to the other zones. With 9 instances in three zones, losing one leaves 6, which must now carry all 600 requests a second.
- **Static stability means spare capacity:** a statically stable service keeps working through an impairment without changing anything. AWS overprovisions such services by 50 percent across three zones, so each zone runs at about 66 percent of its tested level and the remaining two reach 100 percent when one is lost.
- **More zones need less spare:** to survive losing one of N zones, every zone needs peak / (N - 1). Three zones need 9 instances, 50 percent extra; two zones need 12, 100 percent extra.
- **Do not count on launching during an outage:** sized for peak alone, losing a zone leaves the service short, here by 2 instances and 200 requests a second, until new instances launch. Launching is control-plane work, which a statically stable design does not depend on during the event.

## Try it

1. Press play at the defaults: three zones, sized to survive one, all healthy. **Requests dropped** reads 0, **Load vs tested** 67% and **Instances** 9.
2. Switch on **One zone impaired**. The load balancer moves zone 1's traffic to the other two. **Requests dropped** still reads 0, **Load vs tested** 100% and **Instances to launch** 0.
3. Set **Capacity** to Just enough for peak. With zone 1 lost, 4 instances face 600 requests a second. **Requests dropped** reads 200, **Load vs tested** 150% and **Instances to launch** 2.
4. Set **Capacity** back to Survive one zone and **Zones** to 2 zones. One zone must carry everything. **Requests dropped** reads 0 and **Instances** 12.

## Sources

- [AWS Regions and Availability Zones (AWS docs)](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions-availability-zones.html): Regions are separate geographic areas; Availability Zones are isolated locations within a Region, each one or more discrete data centres with redundant power, networking and connectivity in separate facilities
- [AWS Availability Zones (AWS docs)](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-availability-zones.html): each Region has at least three Availability Zones; AZ codes are mapped independently per account in the oldest Regions for accounts created before November 2025; an AZ ID is the same physical location in every account
- [Availability Zone IDs for your AWS resources (AWS RAM docs)](https://docs.aws.amazon.com/ram/latest/userguide/working-with-az-ids.html): us-east-1a in one account might not be the same physical location as us-east-1a in another; use AZ IDs such as use1-az1 across accounts
- [Static stability using Availability Zones (Amazon Builders' Library)](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/): statically stable services keep working through an impairment without launching instances; Auto Scaling groups across three or more zones overprovisioned by 50 percent, each zone at about 66 percent of its load-tested level; instances in an impaired zone fail health checks and the Application Load Balancer shifts traffic away; EC2's control plane and data plane
