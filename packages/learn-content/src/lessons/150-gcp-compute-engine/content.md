## Overview

Compute Engine runs virtual machines (VMs) on Google's host servers, and a host sometimes has to be emptied: for maintenance of its hardware or software, or, for Spot VMs, because Compute Engine wants the capacity back. What a VM does then is decided by its provisioning model and its host maintenance policy. Here a managed instance group of 10 VMs transcodes video, 3 jobs an hour per VM. When the event arrives each affected VM holds 12 minutes of unsaved work, and saving a checkpoint to Cloud Storage takes 45 seconds. You choose the VM setup, the share of the fleet the event reaches, and whether Spot VMs ask for the 120-second preemption notice. The workload numbers and the 60% Spot discount are this example's, not Google's.

## How it works

- **Hosts are emptied for maintenance:** a host event is planned maintenance, urgent maintenance for a part that is about to fail, or a host error. Each VM's host maintenance policy says what happens to it: onHostMaintenance is MIGRATE or TERMINATE, and automaticRestart is on or off.
- **Live migration keeps the VM running:** MIGRATE is the default for standard VMs. Compute Engine moves the running VM to another host in the same zone without a reboot, keeping its IP addresses, disks and application state. The VM is paused only for a very brief blackout, and the disruption is typically much less than 1 second. All 10 VMs keep working.
- **Terminate stops and restarts the VM:** with TERMINATE, Compute Engine sends a soft power-off signal, waits 60 seconds for a clean shutdown and sets the VM to TERMINATED. Automatic restart, on by default for standard VMs, starts it again on the same host or another in the zone. 60 seconds covers the 45-second checkpoint, but the fleet is short until the VMs are back.
- **Spot VMs can be preempted at any time:** Spot VMs are excess capacity at discounts of up to 91%. In return Compute Engine can preempt them at any time, they cannot live migrate or restart automatically, and no service level agreement covers them. TERMINATE is the only maintenance behaviour they accept.
- **The notice decides what is saved:** preemption sets the VM's preempted metadata value to TRUE. By default the Soft Off signal follows at once, and a shutdown script gets a best-effort shutdown period of up to 30 seconds: too short for a 45-second checkpoint, so each VM loses its 12 minutes. A preemption notice duration of 120 seconds lets the workload save first.
- **The group recreates stopped VMs:** a managed instance group keeps trying to recreate preempted Spot VMs from its instance template, and succeeds only when capacity is available again. Until then the batch runs on what is left: 6 VMs finish 18 jobs an hour, not 30.

## Try it

1. Press play at the defaults: standard VMs that live migrate, 40% of the fleet affected. **Work lost** reads 0 VM-minutes and **VMs working** 10 of 10.
2. Set **VM setup** to Standard, terminate. **VMs stopped** reads 4, **Time to save** 60 s, and **Work lost** stays 0.
3. Set **VM setup** to Spot. **Fleet price** falls to 40% of on-demand, **Time to save** to 30 s, and **Work lost** reads 48 VM-minutes.
4. Switch on **120-second notice**. **Work lost** returns to 0 and **Time to save** reads 150 s, while **VMs working** stays 6 of 10.

## Sources

- [About host events (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/host-maintenance-overview): kinds of host event; by default most instances live migrate; terminate sends a soft power-off and waits 60 seconds; automatic restart on the same host or another in the zone
- [Live migration process during maintenance events (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/live-migration-process): live migration keeps IP addresses, disk data and application state; source brownout, blackout and target brownout; disruption typically much less than 1 second
- [Set the host maintenance policy for a compute instance (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/setting-vm-host-options): onHostMaintenance defaults to MIGRATE and automaticRestart to on, except for Spot VMs, which can only terminate and cannot restart automatically
- [Spot VMs (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/spot): discounts of up to 91%; preemption at any time; the preempted metadata value, a notice duration of 0 or 120 seconds, and a best-effort shutdown period of up to 30 seconds; managed instance groups recreate Spot VMs when resources are available
- [Create and use Spot VMs (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instances/create-use-spot): gcloud flags for Spot VMs; detecting preemption from the metadata server; saving progress in the workload or in a shutdown script
- [Create a MIG that uses Spot VMs (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instance-groups/create-mig-with-spot-vms): an instance template with the spot provisioning model and a managed instance group created from it
- [Query metadata server for maintenance event notices (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/metadata/getting-live-migration-notice): the maintenance-event metadata key changes 60 seconds before a live migration, if the VM has queried it
- [Instance groups (Compute Engine docs)](https://docs.cloud.google.com/compute/docs/instance-groups): a managed instance group recreates VMs that stop, crash or are preempted
