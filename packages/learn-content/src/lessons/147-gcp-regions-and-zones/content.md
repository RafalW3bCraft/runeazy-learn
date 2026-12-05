## Overview

Google Cloud places resources in regions, independent geographic areas, and every region is made of three or more zones. Each Compute Engine resource is zonal, regional or global, and that scope decides both where it can be used and what an outage takes with it. Here one web service runs in europe-west1 behind a global external Application Load Balancer: 6 web VMs in a managed instance group (MIG), and its data on a disk or in a bucket. You choose the scope of the VMs and of the data, then take away zone europe-west1-b or the whole region. The service and its VM counts are this example's.

## How it works

- **Every resource has a scope:** a zonal resource, such as a VM or a zonal disk, can be used only in its zone; a regional resource, such as a subnet, a regional static IP address or a regional disk, only in its region; a global resource, such as an image, a VPC network or a load balancer's global IP address, from any region.
- **A zone is one failure domain:** Google's guidance is to treat a zone as a single failure domain. A zonal MIG keeps all 6 VMs in europe-west1-b, so an outage of that zone leaves 0 of 6 running.
- **A regional MIG spreads VMs evenly:** by default a regional MIG uses three zones and the target distribution shape EVEN, where the VM count in any two zones differs by at most 1: 6 VMs become 2, 2 and 2. Losing zone b leaves 4 running, and the group adds none unless autoscaling is configured.
- **The narrowest scope decides:** a service is only as available as the narrowest thing on its serving path. With a regional MIG and a zonal disk in zone b, the zone outage leaves 4 VMs running with no data to read, so every request fails.
- **A regional disk keeps two replicas:** a regional Persistent Disk writes synchronously to replicas in two zones of one region. After a zonal outage you force-attach it to a VM in the other zone, an operation that takes under a minute; a zonal disk cannot be force-attached.
- **Surviving a region takes two regions:** everything regional goes with its region. A second regional MIG in europe-west3 behind the same global load balancer keeps 6 of 12 VMs running, and a dual-region bucket keeps serving every object it has replicated; that replication is asynchronous.

## Try it

1. Press play at the defaults: regional MIG, zonal disk, zone europe-west1-b down. **VMs running** reads 4 of 6, yet **Requests answered** reads 0% and **Data copies reachable** 0 of 1 zone.
2. Set **Data** to Regional disk. **Data copies reachable** reads 1 of 2 zones and **Requests answered** 100%.
3. Set **Outage** to Region europe-west1. **VMs running** reads 0 of 6 and **Data copies reachable** 0 of 2 zones.
4. Set **Web VMs** to Two regional MIGs and **Data** to Dual-region bucket. **VMs running** reads 6 of 12 and **Requests answered** 100%.

## Sources

- [Global, regional, and zonal resources (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/regions-zones/global-regional-zonal-resources): every Compute Engine resource is global, regional or zonal; zonal resources are usable only in their zone, regional ones only in their region; the lists of each kind; a zonal disk cannot be force-attached, a regional disk can
- [Regions and zones (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/regions-zones): regions are independent geographic areas made of zones; zone names such as europe-west1-b; spreading resources over zones and regions; the europe-west1 and europe-west3 example
- [Geography and regions (Google Cloud docs)](https://docs.cloud.google.com/docs/geography-and-regions): a region has three or more zones; treat a zone as a single failure domain; zonal, regional and multi-regional resources; what to use to withstand a zone or a region being lost
- [About regional MIGs (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instance-groups/regional-migs): three zones by default; target distribution shape EVEN, counts differ by at most 1; VMs in the remaining zones keep serving and the group adds none without autoscaling; overprovisioning advice
- [About synchronous disk replication (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/about-regional-persistent-disk): a regional disk replicates synchronously between two zones of a region; failover by force-attach in under a minute
- [Manage failures for regional disks (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/repd-failover): a write is acknowledged when both replicas have it; the degraded state; what to do when the primary or secondary zone fails
- [Data availability and durability (Cloud Storage docs)](https://docs.cloud.google.com/storage/docs/availability-durability): dual-region and multi-region buckets stay available through a regional outage; replication across regions is asynchronous, 99.9% of new objects within a target of one hour and all within 12 hours
- [Cloud Load Balancing overview (Cloud Load Balancing docs)](https://docs.cloud.google.com/load-balancing/docs/load-balancing-overview): a global load balancer supports backends in several regions behind one anycast IP address, with automatic multi-region failover
