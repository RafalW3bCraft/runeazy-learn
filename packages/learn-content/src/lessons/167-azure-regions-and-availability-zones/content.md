## Overview

An Azure region is a set of datacenters, and many regions provide availability zones: separated groups of datacenters with independent power, cooling and networking. Regions with zones have at least three, and East US 2 has four. Where your VMs run inside a region is your choice: nonzonal, pinned to one zone, in an availability set, or spread across zones. Here a web service runs identical VMs behind a load balancer in a region with three zones. You choose the deployment, the number of VMs and a failure: one rack in zone 1, or all of zone 1. The counts are this example's worst cases.

## How it works

- **Nonzonal VMs can land anywhere:** a VM you do not configure for zones is nonzonal, or regional. Azure might place it in any zone, you cannot see which, and an outage of any zone could take it. This model shows the worst case: all of them in zone 1.
- **A zonal VM shares its zone:** a zonal VM is pinned to the one zone you select and stays down until that zone recovers. Pinning 3 VMs to zone 1 keeps them close together, and a zone 1 outage leaves 0 of 3.
- **Zone resilience needs two zones:** a resource is resilient to a zone failure only if it uses two or more zones. 3 VMs in zones 1, 2 and 3 lose one VM to a zone 1 outage and 2 keep serving; the load balancer and your application must use the VMs that are left.
- **Availability sets spread racks:** an availability set spreads its VMs over up to 3 fault domains, groups that share a power source and network switch, and up to 20 update domains, of which only one is restarted at a time during planned maintenance. One failed rack takes one fault domain: 1 of 3 VMs.
- **One datacenter is one risk:** an availability set sits in one datacenter and is still exposed to failures there that reach several fault domains. In this example the set is in zone 1, so a zone 1 outage takes all of its VMs.
- **The SLA follows the placement:** the VM SLA rises above its base level only for two or more VMs: 99.95% in an availability set, 99.99% across availability zones. Nonzonal VMs, VMs in one zone and a single VM stay at the base level.

## Try it

1. Press play at the defaults: zonal, 3 VMs, zone 1 outage. **VMs serving** reads 0 of 3 and **VM SLA** base level.
2. Set **Deployment** to Across zones 1, 2, 3. **VMs serving** reads 2 of 3 and **VM SLA** 99.99%.
3. Set **Deployment** to Availability set. **VMs serving** reads 0 of 3 and **VM SLA** 99.95%.
4. Set **Failure** to A rack in zone 1. **VMs serving** reads 2 of 3 and **Worst-case down** 1.

## Sources

- [What are availability zones? (Azure reliability docs)](https://learn.microsoft.com/en-us/azure/reliability/availability-zones-overview): zones are separated groups of one or more datacenters with independent power, cooling and networking; they also protect against rack or cluster failures; zone-redundant, zonal and nonzonal resources; a resource is resilient to a zone failure if it uses two or more zones; logical to physical zone mapping per subscription; updates one zone at a time; inter-zone round trip under about 2 ms; the list of regions and their zone counts
- [What are Azure regions? (Azure reliability docs)](https://learn.microsoft.com/en-us/azure/reliability/regions-overview): a region is a set of datacenters; regions with availability zones have at least three, some more; paired and nonpaired regions
- [Reliability in Azure Virtual Machines (Azure reliability docs)](https://learn.microsoft.com/en-us/azure/reliability/reliability-virtual-machines): zonal VMs are pinned to one zone and stay down until it recovers; nonzonal VMs might be in any zone; VMs are single-region resources; the SLA rises with two or more VMs across zones or in an availability set
- [Availability sets overview (Azure Virtual Machines docs)](https://learn.microsoft.com/en-us/azure/virtual-machines/availability-set-overview): fault domains and update domains; up to 3 fault domains and 20 update domains; one update domain restarted at a time with 30 minutes to recover; the 99.95% SLA; exposure to datacenter-level failures; lower latency than zones
- [Availability options for Azure Virtual Machines (Azure Virtual Machines docs)](https://learn.microsoft.com/en-us/azure/virtual-machines/availability): there is no insight into the zone of a regional VM, and a failure in any zone can bring it down; availability sets need two or more VMs for the 99.95% SLA
- [Availability zone options for Azure Virtual Machine Scale Sets (Azure docs)](https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/virtual-machine-scale-sets-use-availability-zones): zone-spanning, zonal and regional scale sets; instances spread across availability zones meet the 99.99% SLA; fault domain spreading within each zone
