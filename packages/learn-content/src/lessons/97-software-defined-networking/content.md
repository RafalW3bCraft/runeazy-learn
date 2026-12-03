## Overview

In a cloud, a customer's network is not cables and switches but software. Each VM's packets leave through a virtual switch on its host, which looks up where the destination VM runs and wraps the packet in an outer header addressed to that host. A **control plane** keeps every host's routes up to date as VMs come and go. This lesson follows a virtual network of 10,000 VMs, using numbers from Google's Andromeda, and asks two questions: how many routes the control plane must program, and how much room the tunnel header leaves in each packet.

## How it works

- **Overlay networks:** the virtual network is an overlay on the physical one. VXLAN, for example, puts each VM packet inside outer Ethernet, IP, UDP and VXLAN headers; its 24-bit network identifier allows about 16 million isolated segments. Only the hosts see the outer headers.
- **Control plane:** a control plane tells every host where each VM runs. Andromeda's scales to networks of over 100,000 VMs and processes network updates with a median latency of 184 ms.
- **Preprogrammed routes:** the simple design gives every host with a VM in the network a route to every VM. That grows as VMs times hosts: 10,000 VMs on 10,000 hosts is 100 million routes. Andromeda measured 487 million flows and 74 seconds to program a 40,000-VM network this way.
- **Hoverboard gateways:** Andromeda instead sends flows a host has no route for to Hoverboard gateways, and programs direct routes only for busy flows. 84% of VM pairs never talk and 98% of flows stay under 20 kb/s, so 40,000 VMs need 1.5 million flows, programmed in 1.9 seconds, while gateways carry under 1% of traffic.
- **Encapsulation and MTU:** the outer headers add 50 bytes, and VXLAN tunnel endpoints must not fragment. A 1,500-byte VM packet becomes 1,550 bytes, too big for a 1,500-byte physical network. Google Cloud's VPC networks default to an MTU of 1,460; EC2 allows 9,001-byte jumbo frames inside a VPC.
- **Software fast path:** the per-packet work runs in software on every host. Andromeda's on-host Fast Path has a budget of 300 ns of CPU per packet; expensive features run on separate coprocessor threads.

## Try it

1. Press play at the defaults: 10,000 VMs, Hoverboard programming, 1,500-byte physical MTU, 1,450-byte VM packets. **Routes on each host** reads 37.5, **Routes to program** 375k and **Payload efficiency** 94%.
2. Set **Programming** to Preprogrammed. **Routes to program** reads 100M and **Routes on each host** 10k.
3. Set **VMs in the network** to 40,000. **Routes to program** reads 400M and **Routes on each host** 40k.
4. Set **Programming** to Hoverboard. **Routes to program** falls to 1.5M and **Routes on each host** to 150.
5. Set **VM packet size** to 1,500 bytes. **Packet on the wire** reads 1,550 bytes and **Fits the underlay** no: every full-size packet is dropped.
6. Set **Physical network MTU** to 9,001 bytes. **Fits the underlay** reads yes and **Payload efficiency** 94.2%.

## Model limits

VMs are placed one per host until all 10,000 hosts have one. Preprogrammed routes are counted as VMs times hosts, which gives 400M where Andromeda measured 487M flows; Hoverboard routes scale Andromeda's one 40,000-VM measurement, 37.5 flows per VM, in proportion. Programming time, gateway capacity and per-packet CPU are not modelled. Packets over the physical MTU are counted as dropped; routers could fragment them, but the receiving tunnel endpoint may discard the fragments.

## Sources

- [Dalton et al., Andromeda: Performance, Isolation, and Velocity at Scale in Cloud Network Virtualization (NSDI 2018)](https://www.usenix.org/conference/nsdi18/presentation/dalton): abstract and 1 (over 100,000 VMs; median update latency 184 ms; Fast Path 300 ns per-packet CPU budget; coprocessor path); 3.3 (preprogrammed, on-demand and gateway models; Hoverboard model, offload flows above a usage threshold); 5.3 (10k-host pool; O(n x h) preprogrammed; 40k VMs: 1.5M flows in 1.9 s with Hoverboards, 487M flows in 74 s preprogrammed; 84% of VM pairs never communicate; 98% of flows under 20 kbps; 50x control-plane scalability; about 50k offloaded flows leave under 1% of cluster bandwidth on the gateways)
- [RFC 7348: Virtual eXtensible Local Area Network (VXLAN)](https://www.rfc-editor.org/rfc/rfc7348): 4 (24-bit VNI, up to 16M segments; outer header known only to the tunnel endpoint); 4.3 (VTEPs must not fragment VXLAN packets; set physical MTUs to fit the encapsulation); 5 (outer Ethernet, IPv4, UDP and 8-byte VXLAN headers)
- [Google Cloud: Maximum transmission unit](https://cloud.google.com/vpc/docs/mtu): VPC default MTU 1,460 bytes; valid 1,300 to 8,896; packets over 1,600 bytes dropped with Fragmentation Needed
- [Amazon EC2: Network maximum transmission unit (MTU)](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/network_mtu.html): all instances support 1,500; jumbo frames 9,001; 1,500 over an internet gateway or VPN; 8,500 over inter-region peering
