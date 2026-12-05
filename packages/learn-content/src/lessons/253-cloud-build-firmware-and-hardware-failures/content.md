## Overview

Hardware failures are expected fleet events. Firmware, memory, disks, controllers and network interfaces can remove capacity or silently degrade service. A cloud needs detection, containment and a tested recovery policy for the workloads on the affected host.

## How it works

- **Mechanism:** Once a host is treated as failed, restartable workloads need healthy destination capacity and accessible persistent state. Evacuation is distinct from live migration: lost volatile memory is not transported from a dead host. The example restarts two eligible VMs onto explicit spare slots.
- **Worked example:** Host C runs two VMs. Losing that host makes both unavailable until eligible workloads can restart on healthy capacity. Two spare slots can hold both replacements, but zero spare slots cannot. The example assumes restartable disks and does not migrate lost RAM.
- **Operational decisions:** Fence a failed or uncertain host before allowing replacement writers to use the same storage. Preserve evidence, validate repaired hardware and stage firmware updates. Spare capacity and storage reachability determine whether recovery can proceed; a scheduler cannot create missing physical resources by retrying.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
failed-host: C
affected-VMs: [vm-c1, vm-c2]
required-destination-slots: 2
preconditions: [old-host-fenced, storage-accessible, spare-capacity]
```

## Try it

1. Press play at the defaults. With Host C has failed = On, Restart eligible VMs elsewhere = Off, Spare VM slots = 2, the Unavailable VMs reading is 2.
2. Restart both VMs onto two spare slots. With Host C has failed = On, Restart eligible VMs elsewhere = On, Spare VM slots = 2, the Unavailable VMs reading is 0.
3. Remove spare capacity while restarting. With Host C has failed = On, Restart eligible VMs elsewhere = On, Spare VM slots = 0, the Unavailable VMs reading is 2.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [OpenStack Nova docs: Evacuate instances](https://docs.openstack.org/nova/latest/admin/evacuate.html)
