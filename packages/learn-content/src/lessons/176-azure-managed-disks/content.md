## Overview

Azure managed disks are block storage volumes that Azure manages for virtual machines. A Premium SSD gets a fixed number of IOPS for its size, and the VM size has its own limit for the disk I/O it passes on, so the slower of the two decides what an application gets. Here a database on one VM stripes its data over several identical Premium SSD data disks with host caching off and wants 18,000 IOPS of 8 KiB I/O (this example's numbers). You choose the VM size, the disk size and the number of disks.

## How it works

- **Two limits apply to uncached IO:** with host caching set to None, I/O runs against the disk's provisioning and then the VM's. Asking for more than either allows caps the application, which Microsoft calls disk-level capping and VM I/O capping.
- **Disk size sets the IOPS:** a Premium SSD's IOPS come from its size: P10 500, P15 1,100, P20 2,300, P30 5,000, P40 7,500 and P50 7,500. A P50 doubles the capacity of a P40, not its IOPS.
- **Striped disks add up:** striping several disks gives a combined limit: two P30 disks give 10,000 IOPS, four give 20,000. Microsoft suggests striping when one disk is not enough.
- **The VM size caps the total:** each VM size has an uncached disk IOPS limit: 3,200 for a Standard_D2s_v3, 6,400 for a D4s_v3, 12,800 for a D8s_v3 and 25,600 for a D16s_v3. Four P30 disks on a D4s_v3 deliver 6,400, and 13,600 of their IOPS are above the VM's cap.
- **Each size takes only so many disks:** a size also limits the remote storage disks it takes: 4 for a Standard_D2s_v3, 8 for a D4s_v3, 16 for a D8s_v3, 32 for a D16s_v3. A disk past that limit cannot be attached.
- **Host caching has its own limit:** with host caching on, cache-hit reads count only toward a separate cached limit, 16,000 IOPS on a Standard_D8s_v3, so cached and uncached disks together can pass the uncached limit. This model keeps caching off.

## Try it

1. Press play at the defaults: a Standard_D4s_v3 with four P30 disks. **Delivered IOPS** reads 6400, **Capped by** reads VM limit and **VM uncached consumed** 100%.
2. Set **VM size** to Standard_D16s_v3. **Delivered IOPS** reads 18000 and **Capped by** reads target met.
3. Set **Disk size** to P20. **Delivered IOPS** reads 9200, **Capped by** reads disk limits and **Data disk consumed** 100%.
4. Set **Data disks** to 8. **Disk IOPS total** reads 18400 and **Delivered IOPS** 18000.

## Sources

- [Virtual machine and disk performance (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/disks-performance): uncached, cached and temporary disk I/O paths; disk-level and VM I/O capping with a Standard_D8s_v3 (12,800 uncached IOPS); read-only and read/write host caching; cached limit 16,000 IOPS, separate from the uncached limit
- [Select a disk type for Azure IaaS VMs (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/disks-types): Premium SSD sizes, capacity, provisioned IOPS and throughput, burst IOPS and duration
- [Dsv3 size series (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dsv3-series): uncached Premium SSD IOPS, burst IOPS, maximum remote storage disks and cached read IOPS for each size; retirement on November 15, 2029
- [Azure premium storage: Design for high performance (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/premium-storage-performance): keep the disks' total within the VM size's limits; stripe disks for a combined limit, two P30 disks giving 10,000 IOPS
- [Disk metrics (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/disks-metrics): VM Uncached IOPS Consumed Percentage and Data Disk IOPS Consumed Percentage; 100% means the application is capped by that limit
- [Managed disk bursting (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machines/disk-bursting): credit-based bursting for P20 and smaller, on-demand bursting for larger Premium SSDs, VM-level bursting
