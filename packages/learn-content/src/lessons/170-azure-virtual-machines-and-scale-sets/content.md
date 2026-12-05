## Overview

An Azure Virtual Machine Scale Set runs a group of identical VMs from one image and configuration behind a load balancer. Azure Monitor autoscale changes how many VMs it runs: a profile sets the minimum, maximum and default counts, and rules compare a metric such as Percentage CPU with thresholds. Here the scale set starts at 2 VMs, as in Microsoft's Azure CLI tutorial, and scales out by 3 when average CPU is above 70% over 5 minutes. In this example each VM serves 100 requests a second at 100% CPU; a peak of 520 requests a second lasts an hour, then traffic falls to 150. You choose the scale-in threshold, how many VMs a scale-in removes, and the maximum.

## How it works

- **Rules come in pairs:** an autoscale setting has a profile with a minimum, a maximum and a default instance count, and rules that usually come in pairs: one to scale out, one to scale in. Microsoft's CLI tutorial scales out by 3 above 70% CPU and in by 1 below 30%, averaged over 5 minutes.
- **Limits bound every action:** autoscale never goes above the maximum or below the minimum, both inclusive. With a maximum of 4, the peak needs more than 4 VMs can give: CPU stays at 100% and, in this example, 120 requests a second are dropped.
- **Cooldown spaces the actions:** the autoscale job runs every 30 to 60 seconds, but after a scale action each rule waits for its own cooldown, 5 minutes here, before it may act again. Scale-out rules are checked first; scale-in happens only when no scale-out rule fires.
- **Scale in is checked for flapping:** before a scale-in, autoscale estimates whether the smaller set would trigger a scale-out at once. If so it skips the scale-in, writes Flapping to the activity log and tries again at the next run. The check is never made for scale-out.
- **The margin is a ratio:** with CPU proportional to traffic, removing one of n VMs raises CPU by n/(n-1). So the scale-in threshold must sit below the scale-out threshold times (n-1)/n: at 3 VMs and 70%, below about 46.7%. A threshold of 30% is safe but leaves 5 VMs at 30% after the peak.
- **Big steps are trimmed:** a rule that removes several VMs at once can flap where removing one would not. Autoscale then searches the counts between the target and the current count for one that stays within the thresholds, scales to it, and logs FlappingOccurred.

## Try it

1. Press play at the defaults: scale in below 30%, decrease by 1, maximum 10. **Instances after the peak** reads 5 and **Peak instances** 8.
2. Set **Scale-in threshold** to CPU below 60%. **Instances after the peak** reads 3 and **Scale-ins skipped** 30.
3. Set **Scale-in threshold** to CPU below 45% and **Scale-in step** to decrease by 3. **Flapping entries** reads FlappingOccurred and **Scale-ins skipped** 0.
4. Set the defaults again and **Maximum instances** to 4. **Dropped at full scale** reads 120/s and **Peak average CPU** 100%.

## Sources

- [Understand autoscale settings in Azure Monitor (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/autoscale/autoscale-understanding-settings): profiles with minimum, maximum and default capacity; up to 10 rules per profile; timeGrain, timeWindow and cooldown; the job runs every 30 to 60 seconds; scale-out rules first, scale-in only if all scale-in rules fire; each rule's cooldown counts from the most recent scale action
- [Flapping in Autoscale (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/autoscale/autoscale-flapping): autoscale estimates a pending scale-in and skips it or scales by fewer instances if it would trigger a scale-out; no check for scale-out; small margins and scaling by more than one instance cause flapping
- [Best practices for autoscale (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/azure-monitor/autoscale/autoscale-best-practices): keep a margin between minimum and maximum, which are inclusive; use the same metric to scale out and in; the Flapping and FlappingOccurred activity log entries
- [Tutorial: Autoscale a scale set with the Azure CLI (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/tutorial-autoscale-cli): default and minimum 2, maximum 10; scale out by 3 above 70% and in by 1 below 30% average CPU over 5 minutes; scale-in removes the highest instance IDs first
- [Azure Virtual Machine Scale Sets overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-machine-scale-sets/overview): all VM instances come from the same image and configuration; up to 1,000 VM instances; load balancing with Azure Load Balancer or Application Gateway
