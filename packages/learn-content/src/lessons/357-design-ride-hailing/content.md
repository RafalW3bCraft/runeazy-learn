## Overview

A ride-hailing dispatcher turns a pickup point into a short list of nearby free drivers, ranks them by how soon each can reach the rider, and claims exactly one. Drivers report their location every few seconds, so the list is only as good as that stream is fresh.

## How it works

- **Finding nearby drivers:** The pickup point becomes one H3 hexagon cell. The geo index keeps free drivers grouped by cell in memory, so a lookup reads that cell and its ring of six neighbours instead of the whole city. Candidates are ranked by estimated pickup time on real roads, not straight-line distance: a driver across a river can be close and still far away.
- **Keeping locations fresh:** Every free driver's app sends a GPS fix every few seconds. The fixes travel through a stream partitioned by city, and the geo index moves each driver to the cell of its latest fix. A driver with no fix for a short while is dropped from the index, so the dispatcher never offers a phone that went offline.
- **One driver, one trip:** Two riders can see the same nearby driver at the same moment. The claim is one conditional update in the trips database, `UPDATE drivers SET trip_id = ... WHERE id = ... AND trip_id IS NULL`: exactly one succeeds, and the loser moves on to its next candidate. An offer the driver declines or ignores times out and the rider is matched again.
- **When drivers run short:** With more riders than free drivers in an area, the extra riders wait. Systems respond by widening the search to more rings (longer pickups), matching riders in small batches every few seconds instead of one at a time, and pricing that draws more drivers to busy areas.

## Try it

1. Press play at the defaults: 12 riders, 8 free drivers. Requests reach the dispatcher, claims reach the trips database and come back as trips created. Eight trips are matched and **Riders still waiting** reads 4.
2. Set **Riders in area** to 24 and keep **Free drivers** at 8. Far more orange "no free driver" answers. **Trips matched** stays at 8 and **Riders still waiting** reads 16.
3. Set **Riders in area** to 12 and **Free drivers** to 1. Only one blue location stream is left and one claim succeeds. **Riders still waiting** reads 11.

## Sources

- [H3: Uber's Hexagonal Hierarchical Spatial Index (Uber Engineering, June 27, 2018)](https://www.uber.com/blog/h3/): open-sourced in 2018; sixteen resolutions, each finer cell one seventh the area; one centre-to-neighbour distance for hexagons; used to optimise ride pricing and dispatch, with surge pricing computed from supply and demand in hexagons
- [Tables of Cell Statistics Across Resolutions (H3 docs)](https://h3geo.org/docs/core-library/restable/): resolutions 0 to 15; resolution 8 average hexagon area 0.737 km² and edge 0.53 km
- [Grid traversal functions (H3 docs, v4)](https://h3geo.org/docs/api/traversal/): gridDisk returns every cell within grid distance k, including the origin; ring size 6k, so 7 cells for k = 1 and 19 for k = 2 (fewer near pentagons)
