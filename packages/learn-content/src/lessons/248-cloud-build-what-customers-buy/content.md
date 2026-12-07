## Overview

Customers of an infrastructure cloud do not buy a host. They buy a flavor: a fixed shape such as Wikimedia Cloud VPS's g4.cores2.ram4.disk20, 2 vCPUs and 4 GB of memory. The provider has to fit those shapes onto real hosts. In OpenStack, Nova asks Placement for a host with enough VCPU and MEMORY_MB left, and Placement counts each one against the host's capacity. You choose the flavor, cpu_allocation_ratio and the host's memory, and see how many VMs one host sells and what is left over that nobody can buy. The host's 64 CPUs and the order of 200 VMs are this example's values.

## How it works

- **A flavor is a fixed shape:** a Nova flavor sets the number of vCPUs, the memory in MB and the root disk in GB, and customers pick from the list the provider publishes. Wikimedia names its flavors after the shape: g4.cores2.ram4.disk20 is generation 4, 2 cores, 4 GB of memory and a 20 GB disk. This example counts ram4 as 4096 MB and ignores disk.
- **Placement counts each resource:** each compute host reports an inventory per resource class to Placement: VCPU, MEMORY_MB and DISK_GB. For each one, capacity is (total - reserved) x allocation_ratio, and Placement refuses an allocation that would take used plus requested past it. Nova reserves 512 MB of each host's memory by default (reserved_host_memory_mb), so a 256 GiB host offers 262144 - 512 = 261632 MB.
- **The ratio oversells CPU not memory:** cpu_allocation_ratio is the virtual CPU to physical CPU ratio: at 3, a host with 64 CPUs sells 192 vCPUs, which take turns on the 64. Since the Antelope release new hosts start at 4.0 for VCPU and 1.0 for memory (16.0 and 1.5 before Stein). Wikimedia Cloud VPS sets 3.0 for CPU and 1.0 for memory. In this example only the CPU ratio changes.
- **The first resource to run out decides:** a VM needs its vCPUs and its memory on the same host. 192 vCPUs fit 96 VMs of 2 vCPUs, but 261632 MB fit only 63 of 4096 MB, so the host is full at 63 and the next request gets No valid host was found. Whichever resource runs out first sets the number.
- **What is left over is stranded:** the other resource is left over: at the defaults 192 - 126 = 66 vCPUs that no 2 vCPU, 4 GB VM can use. Set the ratio to 1 and it flips: 64 vCPUs fit 32 VMs, and 127.5 GiB of memory is stranded instead. The host is just as paid for either way.
- **Buy hosts that match the shapes you sell:** a host matches a flavor when its memory is about its CPUs x the ratio x the flavor's GiB per vCPU: 64 x 3 x 2 = 384 GiB. Such a host sells 95 VMs with only 2 vCPUs left, one VM short of 96 because of the 512 MB reserve. Sell a 16 vCPU, 16 GB flavor on it and 191.5 GiB is stranded. Wikimedia ties each flavor to a scheduling pool of hosts with aggregate_instance_extra_specs.

## Try it

1. Press play at the defaults: g4.cores2.ram4.disk20, cpu_allocation_ratio 3 and a 256 GiB host. **VMs per host** reads 63 and **vCPUs left unsold** 66.
2. Set **cpu_allocation_ratio** to 1. CPU now runs out first. **VMs per host** reads 32 and **Memory left unsold (GiB)** 127.5.
3. Set **cpu_allocation_ratio** back to 3 and **Host memory** to 384 GiB. **VMs per host** reads 95 and **vCPUs left unsold** 2.
4. Set **Flavor** to g4.cores16.ram16.disk20 on the same host. **VMs per host** reads 12 and **Memory left unsold (GiB)** 191.5.

## Sources

- [Compute schedulers: Allocation ratios (Nova 2025.2 documentation)](https://docs.openstack.org/nova/2025.2/admin/scheduling.html): cpu_allocation_ratio, ram_allocation_ratio and disk_allocation_ratio allow overcommit; initial ratios 16.0, 1.5 and 1.0 before Stein, 4.0, 1.0 and 1.0 from 27.0.0 Antelope; reserved_host_cpus, reserved_host_memory_mb and reserved_host_disk_mb; RAMWeigher, MetricsWeigher
- [Configuration options (Nova 2025.2 documentation)](https://docs.openstack.org/nova/2025.2/configuration/config.html): reserved_host_memory_mb default 512; reserved_host_cpus default 0; initial_cpu_allocation_ratio 4.0; initial_ram_allocation_ratio 1.0; host_subset_size
- [Flavors (Nova 2025.2 documentation)](https://docs.openstack.org/nova/2025.2/user/flavors.html): VCPUs, Memory MB and Root Disk GB of a flavor
- [Placement API reference](https://docs.openstack.org/api-ref/placement/): resource provider inventories, total, reserved, allocation_ratio, max_unit; allocation_ratio 16.0 with total 8 gives 128 vCPUs
- [placement/objects/allocation.py (Placement stable/2025.2)](https://opendev.org/openstack/placement/src/branch/stable/2025.2/placement/objects/allocation.py): _check_capacity_exceeded, capacity = (usage.total - usage.reserved) * allocation_ratio
- [nova.conf.erb for Flamingo (Wikimedia operations/puppet)](https://github.com/wikimedia/operations-puppet/blob/production/modules/openstack/templates/flamingo/nova/common/nova.conf.erb): cpu_allocation_ratio=3.0, ram_allocation_ratio=1.0, disk_allocation_ratio=1.0, MetricsWeigher with cpu.percent=-1.0, host_subset_size = 2
- [Portal:Cloud VPS/Admin/VM flavors (Wikitech)](https://wikitech.wikimedia.org/wiki/Portal:Cloud_VPS/Admin/VM_flavors): flavor naming, a scheduling pool per flavor, public flavors no larger than 8 cores, 16G RAM and 160G disk
- [Help:Cloud VPS instances (Wikitech)](https://wikitech.wikimedia.org/wiki/Help:Cloud_VPS_Instances): the public g4 flavors as of June 2024
