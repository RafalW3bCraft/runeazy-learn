## Overview

A data centre is a building for turning electricity into computing. Power arrives from the grid at high voltage and passes through **transformers**, **switchboards**, backup systems and server **power supplies** before it reaches a chip. Each step loses some energy as heat, and the heat must then be removed. In 2011 Facebook published the design of its Prineville, Oregon data centre, which removed several of those steps. This lesson follows the power path in a traditional design and in Prineville's, using the losses Facebook published.

## How it works

- **The power path:** utility power is stepped down by a transformer, distributed by switchboards, and in a traditional design passes through a central UPS and PDUs before each server's power supply turns it into low-voltage DC.
- **Losses at each step:** in a traditional design about 2% is lost in the transformer, 6% to 12% in a central UPS that converts AC to DC and back, 3% in PDUs and 10% in 90%-efficient power supplies: 21% to 27% in all.
- **Removing steps:** Prineville dropped the central UPS and PDUs, fed servers 277 volts directly, and used 94.5%-efficient power supplies, losing 7.5% in total.
- **Backup power:** when the grid fails, batteries carry the load at once and diesel generators take over. Prineville's 48-volt battery cabinets beside the racks give 45 seconds at full load.
- **Redundancy and its limits:** Prineville gives each main switchboard its own generator. If one fails to start, the batteries cover only 45 seconds, then the servers on that switchboard lose power.
- **Cooling and PUE:** power usage effectiveness, PUE, is total facility power divided by IT power. Prineville measured 1.07 at full load against 1.5 for a typical data centre, using outside air and evaporative cooling without chillers.

## Try it

1. Press play at the defaults: a traditional design with a lossy UPS, 1,000 kW of servers, grid on. **Lost in conversion (kW)** reads 370.
2. Set **Power design** to Traditional, efficient UPS. **Lost in conversion (kW)** falls to 266.
3. Set **Power design** to Open Compute (Prineville). **Lost in conversion (kW)** falls to 81.
4. Set **Server load (kW)** to 2,000. **Lost in conversion (kW)** reads 162.
5. Set **Grid** to Grid out, generators run. **Servers powered** reads yes.
6. Set **Grid** to Grid out, a generator fails. **Servers powered** reads no.

## Model limits

Losses are the stage figures in Facebook's post, added as the post adds them, and applied to the whole load; real losses vary with load. PUE is shown as the post's two published figures, measured against power delivered to IT equipment, so it is not computed from this lesson's losses. The generator failure affects the servers on one switchboard; the lesson shows that group, not the whole building.

## Sources

- [Park, Designing a Very Efficient Data Center (Engineering at Meta, 2011)](https://engineering.fb.com/2011/04/14/core-infra/designing-a-very-efficient-data-center/): Prineville PUE 1.07 at full load against 1.5 for a typical data centre; WUE 0.31 l/kWh; CapEx 45% lower; traditional losses 21% to 27%: transformer 2%, central UPS 6% to 12%, PDU 3%, 90%-efficient power supply 10%; Prineville 7.5% total with a 94.5%-efficient supply; no central UPS, PDUs or chillers; 277VAC distribution; 48VDC standby UPS giving 45 seconds at full load, 56 kW or 75 kW cabinets with 20 VRLA batteries in five strings; 100% outside air evaporative cooling
- [Open Compute Project, Data Center v1.0 (2011)](https://mvdirona.com/jrh/TalksAndPapers/Open_Compute_Project_Data_Center_v1.0.pdf): 115 kV substation; diesel backup generators, a single engine generator dedicated to a single main switchboard in a block redundant scheme; cold aisle 65°F to 85°F; supply fans on three electrical busses at N+1 redundancy
- [Open Compute Project, Battery Cabinet v1.0 (2011)](https://mvdirona.com/jrh/TalksAndPapers/Open_Compute_Project_Battery_Cabinet_v1.0.pdf): standalone cabinet providing backup power at 48VDC to Open Compute server racks
