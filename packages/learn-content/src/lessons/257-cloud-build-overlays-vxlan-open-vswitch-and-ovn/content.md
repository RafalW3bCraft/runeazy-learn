## Overview

A cloud's tenants each want private networks, often with the same addresses, on one shared physical network. An overlay gives each tenant network a number and carries its packets between hosts inside a tunnel: VXLAN or Geneve, sent by Open vSwitch on every hypervisor. OVN decides the numbers and programs Open vSwitch, from what OpenStack Neutron writes into its database. Here you choose the tunnel type on the hypervisors, how many networks the cloud has (6000 by default, this example's count of logical switches and routers) and one OVN setting, and watch which networks get a tunnel key.

## How it works

- **A VNI names the tenant network:** VXLAN (RFC 7348) wraps a VM's Ethernet frame in UDP, sent to port 4789, with a 24-bit VXLAN Network Identifier. That allows up to 16 M segments, where a 12-bit VLAN ID allows fewer than 4094. VMs in different VXLAN segments cannot talk to each other, so two tenants can reuse the same MAC and IP addresses. The underlay only routes the outer packet from host to host.
- **OVN programs flows from a database:** Neutron's OVN driver writes switches, routers and ports into the OVN Northbound database. ovn-northd turns them into logical flows in the Southbound database and gives each network a tunnel key, its Datapath_Binding. ovn-controller on every hypervisor reads these and programs the local Open vSwitch with OpenFlow, and claims the ports of VMs started there, so other hosts know where to tunnel.
- **Geneve carries the ports too:** OVN sends three things with each tunnelled packet: a 24-bit network id, a 15-bit ingress port and a 16-bit egress port. Geneve carries the network id in its VNI and both ports in a 32-bit option, so a network can have up to 32767 ports. OVN's manual calls Geneve the preferred encapsulation between hypervisors; VXLAN is supported because many top-of-rack switches only speak VXLAN.
- **One VXLAN chassis shrinks every network:** a VXLAN VNI has room for 24 bits only. As soon as any chassis in the cluster lists vxlan in its encap types, ovn-northd runs in VXLAN mode: 12 bits for the network and 12 for the egress port, none for the ingress port. That allows at most 4095 networks and 2048 port ids per network (2047 after the reserved 0), and ACLs that match on the ingress port stop working, for the whole cloud.
- **A network without a key gets no flows:** ovn-northd hands out network keys from its range. When the range is used up it logs "all datapath tunnel ids exhausted" and does not create the network's Datapath_Binding, so the network stays in the Northbound database with no flows on any host. In this example 6000 networks in VXLAN mode leave 1905 without a key. Keys northd already gave out are kept; this example creates every network after the tunnel type is chosen.
- **Keep VXLAN for the VTEP switch only:** OVN's manual recommends switching VXLAN mode off when hypervisors list vxlan only to reach a hardware VTEP switch, with `options:vxlan_mode=false` in NB_Global. Packets to the switch carry only the network id, so they still fit. If the hypervisors tunnel to each other with VXLAN, they need VXLAN mode: the receiving host reads only the low 12 bits of the VNI as the network, so keys above 4095 no longer arrive.

## Try it

1. Press play at the defaults: Geneve on every hypervisor, 6000 networks. **Networks without a key** reads 0.
2. Set **Tunnels** to Geneve, plus VXLAN for a VTEP switch. **VXLAN mode** reads On and **Networks without a key** 1905.
3. Turn on **Set vxlan_mode=false**. **VXLAN mode** reads Off and **Networks without a key** 0 again.
4. Set **Tunnels** to VXLAN between hypervisors. **Networks with a key** reads 6000 but **Networks crossing hosts** 4095.

## Sources

- [ovn-architecture(7): Open Virtual Network architecture](https://www.ovn.org/support/dist-docs/ovn-architecture.7.html): description of the components (Northbound and Southbound databases, ovn-northd, ovn-controller, gateways and the VTEP schema); Life Cycle of a VIF; Design Decisions > Tunnel Encapsulations (24-bit datapath, 15-bit ingress and 16-bit egress port; VXLAN mode: 12-bit datapath and egress port, at most 4095 networks and 2048 ports per network, no ingress-port ACLs; Geneve preferred)
- [ovn-nb(5): OVN Northbound database schema](https://www.ovn.org/support/dist-docs/ovn-nb.5.html): NB_Global options:vxlan_mode (VXLAN mode when at least one chassis has a VXLAN encap; set false when VXLAN is needed only for hardware VTEP gateways)
- [ovn-org/ovn source, branch-26.03 on GitHub](https://github.com/ovn-org/ovn/tree/branch-26.03): northd/en-global-config.c is_vxlan_mode; lib/ovn-util.h OVN_MAX_DP_VXLAN_KEY 4095 and OVN_MAX_DP_KEY_LOCAL; northd/northd.c ovn_port_allocate_key (ports 1 to 2047 or 1 to 32767); lib/ovn-util.c "all %s tunnel ids exhausted"; northd/en-datapath-sync.c; controller/physical.c (VXLAN VNI = datapath key plus port key shifted by 12 bits)
- [RFC 7348: Virtual eXtensible Local Area Network (VXLAN)](https://www.rfc-editor.org/rfc/rfc7348.html): 1 Introduction (VLAN limit of 4094); 4 VXLAN (24-bit VNI, up to 16 M segments); 5 VXLAN Frame Format (UDP port 4789)
- [Neutron: Install and configure OVN manually](https://docs.openstack.org/neutron/latest/install/ovn/manual_install.html): ml2 type drivers; VXLAN networks limited by 12 bits; deployments using VTEP gateways also enable vxlan in ovn-encap-type
