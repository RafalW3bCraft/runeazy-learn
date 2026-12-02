## Overview

A cloud **region** is an independent geographic area where a provider runs data centres. Inside it, **availability zones** are separate groups of data centres, each with its own power, cooling and networking. They are close enough to be joined by fast links and far enough apart that one fire, flood or power cut should take out only one of them. AWS places a region's zones within 100 km of each other; Azure documents round trips of less than about 2 ms between its zones. This lesson runs one service across the zones of a region, then takes a zone, and then the region, away. It is a teaching model: the demand (600 requests a second) and an instance's capacity (100 a second) are made up, but the placement, quorum and over-provisioning arithmetic is exact.

## How it works

- **Regions and zones:** AWS gives every region at least three zones, and Google Cloud intends three in every general-purpose region. Treat a zone as one failure domain: whatever runs in it can fail together. Zones in a region are linked well enough for synchronous replication, so a write can wait for a copy in another zone. Google Cloud notes that a few of its regions house three zones in one or two physical data centres, so check what a zone means where you deploy.
- **Spreading across zones:** a regional load balancer sends requests to instances in every zone and stops sending to a zone whose health checks fail. Spreading six instances over three zones turns a zone failure from an outage into the loss of a third of capacity. If six was exactly what the load needed, a third of requests still fail.
- **Static stability:** provision so that the zones left can carry the full load without launching anything. With k zones, run need / (k - 1) in each: three zones cost 150% of need, two cost 200%. AWS's 2019 article on static stability over-provisions by 50% across three zones, each zone at about 66% of its tested load. Launching replacements during an event depends on a control plane, which the article says is more likely to misbehave when the system is impaired.
- **Replicas and quorum across zones:** a database that commits a write once a majority of three replicas has it, as Raft does, survives the loss of any one replica. One replica per zone survives any one zone. Two replicas in one zone take the majority with them when that zone fails, however many app instances are left.
- **When a whole region fails:** zones do not protect against a regional outage. Surviving one needs a copy of the service and its data in another region, which is a separate plan with its own cost and its own consistency trade-offs.

## Try it

1. Press play at the defaults: 3 zones, 6 instances, one database replica in each zone, nothing failed. **Capacity left** reads 600 of 600 req/s and **Load per instance** reads 100%: all six are needed.
2. Set **Failure** to Zone A. Health checks to zone A go unanswered and the balancer stops sending there. **Capacity left** reads 400 of 600 req/s; **Requests failed** reads 33%.
3. Keep zone A down and set **Instances** to 9. **Requests failed** reads 0% and **Provisioned** reads 150% of need.
4. Keep 9 instances and zone A down, and set **Zones** to 2. Zone A held 5 of the 9. **Capacity left** reads 400 of 600 req/s; **Requests failed** 33%.
5. Set **Zones** back to 3 and **Database replicas** to Two in A, one in B. **Write quorum** reads lost and **Requests failed** reads 100%.
6. Set **Database replicas** to One in each zone and **Failure** to The whole region. **Capacity left** reads 0 of 600 req/s and **Service** reads down.

## Model limits

This is a teaching model. Demand and instance capacity are illustrative; measure your own. The load balancer is assumed to be regional and unharmed, and it drops a failed zone at once, where real health checks take a few failed intervals. A request either commits on a majority of three replicas or fails; leader election, failover time and the many replication schemes of managed databases are left out. A zone failure here is clean and total. Real ones are often partial or gradual, and zones in one region can still share regional dependencies. Provider figures are as their pages showed in November 2026, and the static-stability figures are from the 2019 article.

## Sources

- [AWS: Regions and Availability Zones](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/): Regions (at least three isolated, physically separate zones); Availability Zones (one or more discrete data centres with redundant power, networking and connectivity; within 100 km of each other; synchronous replication between zones)
- [Google Cloud: Geography and regions](https://cloud.google.com/docs/geography-and-regions): Regions and zones (regions are independent; a zone is a single failure domain; three or more zones; the regions that house three zones in one or two data centres); Zonal resources; Regional resources
- [Microsoft Azure: What are availability zones?](https://learn.microsoft.com/en-us/azure/reliability/availability-zones-overview): Datacenters and availability zones (usually within 100 km); Inter-zone networking (round trip under about 2 ms); Availability zone architectural guidance (zones do not protect against a full-region outage)
- [Mike Furr, Static stability using Availability Zones (Amazon Builders' Library, 2019)](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/): Static stability; Active-active on Availability Zones (over-provision by 50% across three zones); Active-standby (a standby in a different zone)
- [Ongaro and Ousterhout, In Search of an Understandable Consensus Algorithm (extended version of the USENIX ATC 2014 paper)](https://raft.github.io/raft.pdf): 5.2 Leader election (votes from a majority); 5.3 Log replication (committed once on a majority)
