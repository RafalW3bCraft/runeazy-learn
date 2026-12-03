## Overview

A rack holds a few dozen servers, and each is cabled to the switch at the top of the rack. Traffic between two servers in the rack turns around at that switch; everything else leaves through a handful of uplinks to the rest of the data centre. Those uplinks usually carry less than the servers below them could send, a ratio called **oversubscription**. This lesson follows a rack of 40 servers at 10 Gb/s with four 40G uplinks, the uplinks Facebook gave each rack in 2014, and asks what each server can actually send.

## How it works

- **Top-of-rack switch:** every server in a rack connects to the rack's top-of-rack (ToR) switch. Google's 2004 racks put up to 40 servers under one ToR. Traffic between servers in the same rack goes through the ToR only.
- **Oversubscription:** the servers' total bandwidth divided by the uplinks'. Forty 10 Gb/s servers are 400 Gb/s; four 40G uplinks are 160 Gb/s: 2.5:1. Al-Fares and colleagues put typical designs at 2.5:1 to 8:1; 5:1 leaves 20% of each host's bandwidth for some traffic patterns.
- **Locality:** traffic that stays in the rack never touches an uplink. With 20% of traffic leaving the rack, 80 Gb/s shares 160 Gb/s of uplinks and every server gets its full 10 Gb/s. Google's high-bandwidth applications once had to fit under a single ToR to avoid its oversubscribed uplinks.
- **Faster servers:** upgrading the servers' network cards without the uplinks raises the oversubscription. The same rack at 25 Gb/s is 1,000 Gb/s over 160: 6.25:1.
- **Uplink failure:** each uplink goes to a different fabric switch, so a failed link or switch costs a share of the rack's uplink bandwidth instead of the whole rack. Losing one of eight 100G uplinks leaves 700 Gb/s.
- **Racks for AI training:** training jobs send most of their traffic between racks. Llama 3's racks held 16 GPUs under one ToR, with no oversubscription inside a pod of 192 racks and 1:7 above it; its parallelism and job scheduler keep traffic inside pods.

## Try it

1. Press play at the defaults: 40 servers at 10 Gb/s, four 40G uplinks, 20% of traffic leaving the rack. **Oversubscription** reads 2.5:1, **Uplink load** 50% and **Per-server throughput** 10 Gb/s.
2. Set **Traffic leaving the rack** to 50%. **Off-rack demand** is 200 Gb/s, **Uplink load** 125% and **Per-server throughput** 9 Gb/s.
3. Set **Traffic leaving the rack** to 100%. **Per-server throughput** falls to 4 Gb/s, the same as **Worst case per server**.
4. Set **Server network card** to 25 Gb/s. **Oversubscription** reads 6.25:1 and **Per-server throughput** stays 4 Gb/s: the faster cards gain nothing off the rack.
5. Set **ToR uplinks** to 8 x 100G. **Oversubscription** reads 1.25:1 and **Per-server throughput** rises to 20 Gb/s.
6. Set **Failed uplinks** to one. **Uplink bandwidth** is 700 Gb/s, **Oversubscription** 1.43:1 and **Per-server throughput** 17.5 Gb/s.

## Model limits

Off-rack traffic shares the live uplinks fairly, as hashing many flows across equal paths roughly does; a few large flows can collide on one uplink and do worse. The ToR itself is assumed non-blocking, every server sends at its card's full rate the whole time, and the fabric above the rack is assumed to have room. The rack sizes and uplinks are illustrations built from Google's and Facebook's published designs, not one site's exact configuration.

## Sources

- [Singh et al., Jupiter Rising: A Decade of Clos Topologies and Centralized Control in Google's Datacenter Network (SIGCOMM 2015)](https://conferences.sigcomm.org/sigcomm/2015/pdf/papers/p183.pdf): 2 (2004 four-post clusters: ToRs serving 40 1G-connected servers, 1G links to four cluster routers; up to 40 servers per ToR; high-bandwidth applications had to fit under a single ToR to avoid heavily oversubscribed ToR uplinks); Table 2
- [Facebook Engineering: Introducing data center fabric (2014)](https://engineering.fb.com/2014/11/14/production-engineering/introducing-data-center-fabric-the-next-generation-facebook-data-center-network/): each ToR has 4 x 40G uplinks, 160G for a rack of 10G-connected servers; four fabric switches per pod, 3+1 redundancy; 48 racks per pod; starting at 4:1 rack-to-rack fabric oversubscription with 12 of 48 spines per plane, upgradable to 2:1 or 1:1; ECMP with flow-based hashing
- [Al-Fares, Loukissas and Vahdat, A Scalable, Commodity Data Center Network Architecture (SIGCOMM 2008)](http://ccr.sigcomm.org/online/files/p63-alfares.pdf): 2.1.2 (oversubscription defined; 5:1 means 20% of host bandwidth for some patterns; typical designs 2.5:1 to 8:1)
- [Llama Team, AI @ Meta, The Llama 3 Herd of Models (arXiv 2407.21783)](https://arxiv.org/abs/2407.21783): 3.3.1 (16 GPUs per rack in two servers under one Minipack2 ToR; 192 racks per pod with full bisection bandwidth; 1:7 oversubscription at the aggregation layer; topology-aware parallelism and scheduler)
- [Jiang et al., MegaScale (arXiv 2402.15627)](https://arxiv.org/abs/2402.15627): 3.6 (each switch layer 1:1 downlink to uplink: 32 of 64 400 Gb/s ports down, 32 up)
