## Overview

Persistent Disk is Compute Engine's durable network block storage: a volume that a VM uses like a local disk but reaches over the network. How fast a volume can go is the lower of two limits, one that comes from the disk's type and size and one that belongs to the VM. Here a database on an N2 VM wants 20,000 read IOPS at peak, this example's number. You choose the disk type, the disk size and the machine type, and read which limit holds the disk back. The model uses the documented read limits of one zonal data disk on an N2 VM.

## How it works

- **Each GiB includes performance:** every provisioned GiB adds a fixed amount of IOPS and throughput: 0.75 read IOPS on pd-standard (1.5 for writes), 6 on pd-balanced and 30 on pd-ssd. Each type also has a ceiling per VM: 7,500 read IOPS, 80,000 and 100,000.
- **Balanced and SSD add a baseline:** pd-balanced starts at 3,000 IOPS and 140 MiB/s and pd-ssd at 6,000 IOPS and 240 MiB/s, whatever the size. So a 500 GiB pd-balanced disk allows 3,000 + 6 x 500 = 6,000 IOPS. pd-standard has no baseline.
- **The VM has its own limit:** the machine series and vCPU count limit what all disks of one type can do on a VM, together. An N2 VM with 2 to 15 vCPUs allows 15,000 IOPS on pd-balanced or pd-ssd; with 64 or more it allows 80,000 and 100,000.
- **The lower limit wins:** actual performance = MIN (disk limit, VM limit), worked out separately for IOPS and for throughput. A large disk on a small VM, or a small disk on a large VM, is held back by the other side.
- **Growing a disk is one way:** you can increase a Persistent Disk's size at any time, even while a running VM uses it, but you can never reduce it. Size bought for IOPS that the VM cannot use stays provisioned.
- **Hyperdisk separates performance from size:** on a Hyperdisk volume you provision IOPS and throughput independently of size and can change them while it is in use. Google recommends it where the machine series supports it. The limit of the VM still applies.

## Try it

1. Press play at the defaults: a 500 GiB pd-balanced disk on n2-standard-4. **Usable IOPS** reads 6000 and **Short of target** 14000.
2. Set **Disk type** to pd-ssd. **Usable IOPS** reads 15000 and **IOPS held back by** reads VM limit.
3. Set **Machine type** to n2-standard-16. **Usable IOPS** reads 21000 and **Short of target** 0.
4. Set **Disk size** to 2,000 GiB. **Disk IOPS out of reach** reads 41000 while **Usable IOPS** stops at 25000.

## Sources

- [Persistent Disk performance overview (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/performance): actual performance = MIN (disk performance limit, VM machine type limit); per-GiB rates, baselines and per-instance maximums for each type; limits by machine series and vCPU count, including N2; read and write IOPS share one limit
- [Persistent Disk (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/persistent-disks): volumes are durable network block devices; performance scales with provisioned capacity until the limits for the VM's vCPUs are reached; new volumes do not need pre-warming
- [Choose a disk type (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks): Persistent Disk performance depends on provisioned capacity, so improving it means increasing size; Hyperdisk performance is independent of size; use Hyperdisk where the machine series supports it
- [Modify the size of a Persistent Disk (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/resize-persistent-disk): a disk can be increased at any time, attached to a running VM or not, and cannot be reduced; the file system is extended afterwards
- [Edit the machine type of a compute instance (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/changing-machine-type-of-stopped-instance): the machine type of a VM is changed after stopping it
- [Google Cloud Hyperdisk overview (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/hyperdisks): provisioned IOPS and throughput that can be raised or lowered while the volume is in use; which machine series support Hyperdisk
- [About Hyperdisk Balanced (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/hd-types/hyperdisk-balanced): Hyperdisk Balanced takes 3,000 to 160,000 IOPS, at most 500 per GiB, and its performance can be changed once every 4 hours
- [Review disk performance metrics (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/review-disk-metrics): the disk metrics Compute Engine sends to Cloud Monitoring
- [Create a new Persistent Disk volume (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/disks/add-persistent-disk): size ranges and the gcloud commands to create and attach a disk
