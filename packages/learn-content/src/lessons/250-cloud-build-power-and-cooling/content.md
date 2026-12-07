## Overview

A cloud's servers sit in racks, and each rack gets its power from two circuits, A and B, fed by different UPS systems. Every server has two power supplies, one plugged into each side, so a failed UPS, a tripped breaker or planned maintenance on one side leaves the rack running on the other. That only works if one circuit can carry the whole rack. Here a rack in an Equinix data centre holds dual-corded servers drawing 0.5 kVA each, this example's figure. You choose how many servers, which circuit pair the rack has, and whether circuit B fails.

## How it works

- **Two circuits from two UPS systems:** Equinix delivers power to a cabinet as a redundant pair of AC circuits: a matching pair, the same voltage and amperage, fed by diverse UPS systems. One circuit alone is allowed, but Equinix encourages the pair for resiliency. Two circuits from the same UPS would fail together, so the pair would protect against nothing upstream.
- **Each server splits its load:** a dual-corded server plugs one power supply into the A side and one into the B side, and both share the load. This example splits it exactly in half: 8 servers at 0.5 kVA draw 4 kVA, 2 kVA from each circuit. When B fails, every server's A supply takes the whole load at once, and circuit A carries 4 kVA.
- **One circuit must carry the whole rack:** Equinix's rule is that you may spread the load across both circuits, but it must not exceed the capacity of a single circuit, so that one circuit can carry the full load if the other fails. Each circuit then runs at no more than half of what it can carry. The half left over is not waste; it is the failover.
- **Usable power depends on the circuit:** Equinix calls the most one circuit may carry its Circuit-Usable kVA. In the Americas a 120/208 V circuit may be loaded to 80% of its size, and a 240/415 V circuit, or any circuit in Europe or Asia-Pacific, to 100%. So a 208 V 30 A circuit is 6.24 kVA but usable to 4.99 kVA; 230 V 32 A gives 7.36 kVA, and 400 V 16 A three-phase 11.09 kVA.
- **An overload trips the surviving breaker:** with both circuits up, 16 servers put 4 kVA on each side, under the 4.99 kVA limit, and nothing looks wrong. When B fails, A must take 8 kVA and its breaker trips, so the rack loses both sides. Data Center Knowledge gives the same case in amps: 16 servers at 2 A on a 20 A pair. Start-up surges are another reason for the margin; this example trips a circuit as soon as it is over its limit.
- **Every kilowatt in leaves as heat:** nearly every watt a server draws becomes heat in the room, which is why Equinix says a cabinet's rating also indicates the cooling it needs. Equinix reports a global annual PUE of 1.42 for 2023, so IT is about 70% of its energy; at that ratio 4 kW of servers comes with about 1.68 kW of cooling and losses. Hot and cold aisles, blanking panels and a cold aisle of up to 27°C keep that overhead down.

## Try it

1. Press play at the defaults: 8 servers on a 208 V 30 A pair, both circuits up. **Load on circuit A** reads 2 kVA.
2. Set **Servers** to 16. Each circuit carries 4 kVA, under its 4.99 kVA limit. **Survives losing a circuit** reads No.
3. Turn on **Circuit B fails**. Circuit A would need 8 kVA, so its breaker trips. **Servers running** reads 0.
4. Set **Circuit pair** to 400 V 16 A, three phase. One circuit can carry 11.09 kVA. **Servers running** reads 16.

## Sources

- [Secure Cabinet with kVA-Based Power (Equinix Product Documentation)](https://docs.equinix.com/colocation/secure-cabinets/colo-secure-cabinets-kva): a redundant power circuit pair is matching in voltage and amperage and fed by diverse UPS systems; the load must not exceed the capacity of a single circuit; maximum allowable draw per circuit by region (80% for 120/208 V in the Americas, 100% for 240/415 V, EMEA and APAC); draw cap in kVA; installed primary capacity at most twice the draw cap; the cabinet rating indicates the cooling needed
- [Power (Equinix Product Documentation)](https://docs.equinix.com/colocation/about/colo-power): redundant pairs of AC circuits, the Draw Cap in kVA, Circuit-Usable kVA, recommended circuits by cabinet rating (208 V 30 A single phase 4.99 kVA, 230 V 32 A 7.36 kVA, 400 V 16 A three phase 11.09 kVA)
- [Customer Installation Guidelines (Equinix Product Documentation)](https://docs.equinix.com/colocation/colo-customer-install-guidelines): IT equipment about 70% of energy, global annual PUE 1.42 as of December 2023; cold aisles up to 27°C; blanking panels; phase balancing; in-rack ATS only for single-corded equipment
- [Cooling (Equinix Product Documentation)](https://docs.equinix.com/colocation/about/colo-cooling-intro): air containment, cold and hot sides of a cabinet, rear-door heat exchangers and direct-to-chip liquid cooling
- [Design Tips for the Dual Powered Data Center (Data Center Knowledge)](https://datacenterknowledge.com/build-design/design-tips-for-the-dual-powered-data-center): 8 servers at 2 A on a 20 A A-B pair, 8 A per side and 16 A on A when B fails; 16 servers put 32 A on a 20 A circuit and the breaker trips; the 80% margin also covers start-up surges
