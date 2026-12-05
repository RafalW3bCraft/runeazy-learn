## Overview

An Azure Virtual Network gives Azure resources such as virtual machines a private network of their own, split into subnets. Network security groups (NSGs) filter the traffic: each holds rules that allow or deny traffic, and it can be associated with a subnet, with a VM's network interface (NIC), or both. Here a web VM at 10.0.1.4 sits in a subnet whose NSG allows HTTPS from the internet, and a jump box in another subnet connects to it over SSH. You choose what NSG the web VM's NIC has, whether the subnet NSG also gets a custom Deny-Everything rule, and that rule's priority.

## How it works

- **Rules run in priority order:** each rule has a priority from 100 to 4096. Azure processes rules from the lowest number up and stops at the first rule that matches the source, destination, ports and protocol. Two rules can't share a priority and direction.
- **Default rules sit at the bottom:** every NSG gets default rules that can't be removed: inbound AllowVNetInBound at 65000, AllowAzureLoadBalancerInBound at 65001 and DenyAllInbound at 65500. So traffic from inside the virtual network is allowed and everything else is denied, unless a custom rule matches first.
- **Subnet first then NIC:** for inbound traffic Azure processes the subnet's NSG first, then the NIC's. For outbound traffic the order is reversed: the NIC's NSG, then the subnet's. Traffic one NSG denies never reaches the other.
- **Both NSGs must allow:** with an NSG on both the subnet and the NIC, a port is open only if both allow it. An NIC NSG with only default rules denies HTTPS from the internet through DenyAllInbound, even though the subnet NSG allowed it.
- **Flow records make NSGs stateful:** an NSG keeps a flow record for each connection, so replies to an allowed connection need no rule of their own. Rule changes apply only to new connections; an open SSH session survives the removal of the rule that allowed it.
- **Pick the subnet or the NIC:** Microsoft advises associating an NSG with the subnet or the NIC, not both, because rules at two levels conflict in ways that are hard to troubleshoot. The effective security rules of a NIC show both NSGs together.

## Try it

1. Press play at the defaults: the NIC has an NSG with default rules only. **Wanted flows allowed** reads 1 of 2 and **NIC NSG on HTTPS** reads DenyAllInbound (65500).
2. Set **NSG on the NIC** to None. **Wanted flows allowed** reads 2 of 2.
3. Turn on **Deny-Everything rule**. **Wanted flows allowed** reads 1 of 2 and **Jump SSH decided by** reads Deny-Everything (4000).
4. Set **Deny-Everything priority** to 200. **Wanted flows allowed** reads 0 of 2.

## Sources

- [Azure network security groups overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/network-security-groups-overview): rule properties; priority from 100 to 4096, processed lowest number first, processing stops at the first match; no two rules with the same priority and direction; flow records make NSGs stateful; rule changes affect only new connections; the default inbound and outbound rules and their priorities; default rules can't be removed but can be overridden
- [How network security groups filter network traffic (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/network-security-group-how-it-works): an NSG can be associated with subnets and network interfaces; inbound the subnet NSG is processed first, then the NIC NSG; outbound the reverse; both must allow a port; the default rule allows traffic inside a subnet; associate an NSG with the subnet or the NIC, not both
- [Diagnose a virtual machine network traffic filter problem (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/diagnose-network-traffic-filter-problem): the effective security rules of a network interface aggregate the NIC and subnet NSGs; az network nic list-effective-nsg; the VM must be running
- [Azure service tags overview (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/service-tags-overview): what the VirtualNetwork, Internet and AzureLoadBalancer tags cover
- [az network nsg rule (Microsoft Learn)](https://learn.microsoft.com/en-us/cli/azure/network/nsg/rule): az network nsg rule create, its parameters and defaults; priority between 100 and 4096, unique in the collection
- [What is Azure Virtual Network? (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/virtual-network/virtual-networks-overview): what a virtual network is; filtering traffic between subnets with network security groups
