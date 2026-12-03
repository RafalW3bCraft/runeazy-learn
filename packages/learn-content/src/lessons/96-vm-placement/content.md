## Overview

A cloud gets millions of VM requests a day, and each must land on a physical host with enough free cores and memory. Many hosts usually qualify, so the placement service also needs a preference: **pack** VMs tightly onto as few hosts as possible, or **spread** them across many. This lesson places a repeatable stream of VMs on 16 hosts of 64 cores and 256 GiB, and compares what each preference leaves behind: empty hosts, headroom, and capacity no VM can use.

## How it works

- **Validator rules:** first, rule out every host that cannot take the VM: too few free cores or too little memory, or the wrong hardware. Azure's Protean calls these validator rules; OpenStack calls them filters.
- **Best fit:** among the hosts that fit, choose the one left fullest. Packing fills some hosts and leaves others empty, so large VMs still find room. Protean's BestFit rule scores hosts by their weighted free resources after placing; at the defaults, 60 VMs use 9 hosts and leave 7 empty.
- **Spread:** choose the emptiest host instead, Borg's "worst fit". Every host keeps headroom for load spikes and fewer VMs share a host, but the same 60 VMs touch all 16 hosts and no whole-host VM fits anywhere.
- **Packing density:** Protean's measure of how tightly VMs are packed: allocated cores over the cores of hosts that are not empty. Best fit reaches 97% here, spread 55%, for the same VMs.
- **Stranded resources:** with mixed shapes, a host can run out of memory with cores still free, or the reverse. Borg calls such leftovers stranded. Here 11 VMs are turned away while 132 cores sit stranded.
- **Placement at scale:** one Protean instance serves a whole availability zone of 10,000 to 100,000 machines, typically in about 20 ms per VM, at up to 2,000 requests a second, using around a hundred rules.

## Try it

1. Press play at the defaults: best fit, general-purpose shapes, 60 requests. **Hosts in use** reads 9 of 16, **Empty hosts** 7, **Packing density** 97% and **Room for 64-core VM** yes.
2. Set **Preference** to Spread. **Hosts in use** reads 16 of 16, **Packing density** 55%, **Room for 64-core VM** no and **Most VMs on one host** 5, against 9.
3. Set **Requests** to 120. **VMs placed** reads 108 of 120 and **First turned away** request 95.
4. Set **Preference** to Best fit. **VMs placed** reads 106 of 120, **First turned away** request 107 and **Packing density** 100%.
5. Set **VM shapes** to Mixed. **VMs placed** reads 109 of 120, yet **Stranded cores** reads 132 and **Stranded memory** 160 GiB.
6. Set **Requests** to 60. **Empty hosts** is 7 again, **Packing density** 90%, and **Stranded cores** 60 with **Stranded memory** 128 GiB.

## Model limits

VMs arrive one at a time and never leave, so there are no holes from departures, no live migration and no defragmentation. Hosts are identical and only cores and memory count: no GPUs, disks, racks or fault domains. Best fit weighs a free core and a free 4 GiB equally; real systems tune weights by scarcity and combine many rules. The 16-host cell and the VM shapes are illustrations, not Azure's or Google's.

## Sources

- [Hadary et al., Protean: VM Allocation Service at Scale (OSDI 2020)](https://www.usenix.org/conference/osdi20/presentation/hadary): abstract (one instance per availability zone of 10-100k machines; 85-90% on a key utilization metric); 1 (1% less fragmentation worth about $100M a year; millions of VMs a day; typically 20 ms per VM; up to 2,000 requests per second); 2.2 (94% of requests for a single VM); 3 (validator and preference rules; around one hundred rules; BestFit, PreferNonEmptyMachines, PreferEmptierClusters; randomized tie-breaking); 6.3 (packing density defined; some machines kept empty for failover of large VMs)
- [Verma et al., Large-scale cluster management at Google with Borg (EuroSys 2015)](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/): 3.2 (E-PVM scoring spreads load, "worst fit", leaving headroom but fragmenting for large tasks; "best fit" leaves machines empty and penalizes mis-estimation; hybrid reduces stranded resources, 3-5% better packing efficiency than best fit)
- [OpenStack Nova documentation: Compute schedulers](https://docs.openstack.org/nova/latest/admin/scheduling.html): filtering out hosts that cannot satisfy a request, then weighing the rest
