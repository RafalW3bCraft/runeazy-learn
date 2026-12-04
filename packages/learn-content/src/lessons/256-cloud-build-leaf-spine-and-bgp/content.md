## Overview

A modern data-centre network connects every top-of-rack **leaf** switch to every **spine** switch. Traffic from one rack to another crosses exactly one spine, so there are as many equal paths between two racks as there are spines. **BGP** tells each switch which prefixes sit behind which neighbour, and **equal-cost multipath (ECMP)** spreads flows across all the paths. RFC 7938 describes running EBGP as the only routing protocol in such a fabric; Facebook built its 2014 data-centre fabric that way.

## How it works

- **Leaf and spine:** each leaf has one uplink to each spine and no links to other leaves; each spine has one link to each leaf. In RFC 7938's terms this is a Clos topology.
- **Equal-cost paths:** the number of ECMP paths between two top-of-rack switches equals the number of spines. Each leaf hashes every flow onto one of them, so a flow keeps its order while different flows spread out.
- **BGP as the only protocol:** RFC 7938 uses EBGP on every link: all spines share one private AS number, and each top-of-rack switch gets its own, from the private range 64512-65534. BGP floods less than a link-state protocol and keeps no periodic refresh.
- **Losing a spine:** its paths are withdrawn and the leaves rehash flows onto the rest. Capacity shrinks with it: RFC 7938 notes that losing one of two links doubles the utilisation of the other. A surviving path is not proof the traffic fits.
- **Detecting failure:** a switch that sees its link go down can withdraw routes within milliseconds. A failure the link does not show, such as a hung peer, waits for the BGP hold timer, at least three seconds, so convergence takes multiple seconds; BFD can detect it in under a second.
- **Facebook fabric:** pods of 48 racks, each top-of-rack switch with 4 x 40G uplinks to four fabric switches, and four planes of spine switches, 12 per plane at first out of a possible 48, routed with BGP4 only. The starting rack-to-rack oversubscription was 4:1.

## Try it

1. Press play at the defaults: two spines, none failed, traffic at 40% of the fabric. **Available fabric paths** reads 2 and **Spine link use** 40%.
2. Set **Failed spine switches** to 1. **Available fabric paths** reads 1 and **Spine link use** 80%.
3. Set **Traffic between racks** to 60% of fabric. **Spine link use** reads 120%: the surviving path cannot carry it.
4. Set **Spine switches** to 4. **Available fabric paths** reads 3 and **Spine link use** 80%.
5. Set **Failed spine switches** to 2. **Available fabric paths** reads 2 and **Spine link use** 120%.
6. Set **Failure detection** to BGP hold timer. **Failure detected in** reads 3 s or more.

## Model limits

The model has two leaves and up to four spines, a single tier with no pods or planes. It spreads traffic perfectly evenly, while real ECMP hashes flows and can leave some links busier than others. Link use is offered load divided by surviving capacity; queues, drops and the traffic lost during convergence are not modelled, and nor are BGP timers beyond naming the detection method.

## Sources

- [Lapukhov, Premji and Mitchell, RFC 7938: Use of BGP for Routing in Large-Scale Data Centers (IETF, August 2016)](https://www.rfc-editor.org/rfc/rfc7938): sections 3.2 (Clos topology, Tier 1 spines, Tier 3 top-of-rack switches), 5.1 (why EBGP: less flooding than link-state IGPs, no periodic refresh), 5.2.1 (private ASNs 64512-65534; one ASN for all Tier 1 devices, a unique ASN per Tier 3 device), 6.1 (ECMP paths between Tier 3 devices equal the Tier 1 devices), 7.1 (hold timer minimum three seconds, convergence of multiple seconds; interface failure often detected in milliseconds; BFD), 8.2.1 (one link failing doubles the utilisation of the remaining link)
- [Andreyev, Introducing data center fabric, the next-generation Facebook data center network (Facebook Engineering, 14 November 2014)](https://engineering.fb.com/2014/11/14/production-engineering/introducing-data-center-fabric-the-next-generation-facebook-data-center-network/): pods of 48 racks; four fabric switches per pod; 4 x 40G uplinks per top-of-rack switch; four spine planes, up to 48 spines each, 12 per plane at first; 4:1 rack-to-rack oversubscription at the start; BGP4 as the only routing protocol
