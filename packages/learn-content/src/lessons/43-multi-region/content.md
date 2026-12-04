## Overview

One region is not enough for a shop with customers on two continents, for two reasons. **Distance**: light in glass fibre covers about 200 km per millisecond, so a round trip between Berlin and Virginia takes about 100 ms, whatever the servers do. And **failure**: a whole region can go dark, and then everything in it is gone at once.

So the shop runs in two regions, **Virginia** and **Frankfurt**, each with its own app servers and its own full copy of the data. Every write made in one region is copied to the other. Copying across an ocean is either slow or late: wait for the copy and every write costs a round trip; do not wait and, for a moment, the two regions disagree.

This topic is about that moment: what a region failure takes with it, and what happens when both regions change the same thing inside it. The shop's database here is **Cassandra**, with one datacenter per region. Replication, CAP, DNS and Health checks and failover are assumed.

## How it works

- **Routing to the nearest region:** DNS with latency-based routing, such as Amazon Route 53, answers each customer with the address of the region closest to them, and leaves out a region that fails its health checks. With **anycast**, one address is announced from many places and the network carries each customer to the nearest; it does not wait for DNS answers to expire.
- **Active-passive:** one region takes all writes and the other keeps an asynchronous copy, ready to take over. When the active region fails, the writes it had not yet copied are missing on the other side: that amount is the **RPO**, recovery point objective. Moving the traffic takes time too, for health checks to fail and DNS answers to expire: that is the **RTO**, recovery time objective.
- **Active-active:** both regions take writes, each answers at once, and copies cross in both directions. Customers get local speed everywhere, and the RPO is still however far behind the copies are.
- **Conflicts and last writer wins:** if both regions change the same item before either copy arrives, they disagree. **Last writer wins** keeps the write with the later timestamp on every replica and silently drops the other. It trusts the servers' clocks (see Clocks and event ordering); data types that merge both changes are the topic of Conflict-free data types.
- **Writes that cannot conflict:** inserts under unique keys lose nothing when two regions race, and nor do writes that set the same value in both, such as marking an order paid. Two different values set outright still lose one. Data shaped like the first two can be written anywhere.
- **Home region:** each item, or each customer, belongs to one region, and only that region may change it. Writes from the other region are forwarded across the ocean, so there are no conflicts, at the price of distance for some requests and a wait if the home region fails.
- **Synchronous across regions:** the write waits until the other region has it too. The RPO is zero, and every write pays one ocean round trip, about 90 ms between Virginia and Frankfurt. With only two regions a synchronous write cannot complete while either is down, so such systems use three regions, where two can still agree.

## Real world

Most large services run active-active for reads and choose per kind of data where writes go. Cassandra lets each query pick its consistency level: `LOCAL_QUORUM` waits only for the local datacenter, and `EACH_QUORUM` waits for a majority in every datacenter. Managed databases make the same choice: DynamoDB global tables copy writes asynchronously by default and settle conflicts by last writer wins, and offer a strongly consistent mode that spans three Regions.

Region failovers are rare, so their RPO and RTO are often discovered during the first real one. Teams that run several regions measure replication lag all the time, alert on it, and practise failing over on purpose. Some shift traffic between regions regularly, so that the switch is a routine and not a rescue.

A failover is also a decision. Before the passive region takes writes, the old one must be fenced off, or after a network split both regions accept writes and the data diverges. Moving back later (failback) has to copy everything written in the meantime. Traffic between regions is billed per gigabyte, and data residency rules can forbid copying some data to another region at all.

## Try it

1. Press play and watch orders flow on both continents at the default settings.
   Yellow **Order** packets go from **CUSTOMERS · US** to **APP · VIRGINIA** and from **CUSTOMERS · EUROPE** to **APP · FRANKFURT**. Each is written to its own region's database (pink) and answered (green) at once, and about a second later a blue **Copy to the other region** crosses between **DATABASE · VIRGINIA** and **DATABASE · FRANKFURT**. **Answer time** on both customer parts is 30 ms. **Not yet copied** on each database hovers around 2: those orders exist in one region only. **Conflicts** on each database climbs by one every few seconds: two orders for the same product, one in each region, changed its stock count before either copy arrived.
2. Drag **Replication lag** to 5 s.
   **Answer time** on both customer parts stays at 30 ms: nobody waits for the copy. But **Not yet copied** on each database rises to about 10, and **Conflicts** climbs several times as fast, because more updates now cross on the way. A slow link does not show up in answer times. It shows up in what a failure would lose and in how often the regions disagree.
3. With **Replication lag** at 5 s, click **DATABASE · VIRGINIA** and press **Simulate failure**.
   US orders now flash red: **Failed / s** on **CUSTOMERS · US** jumps, and **Region** on **APP · VIRGINIA** counts down the failover. After 6 seconds the US orders go to **APP · FRANKFURT** and succeed, with **Answer time** on **CUSTOMERS · US** at about 120 ms. **Orders missing here** on **DATABASE · FRANKFURT** jumps from 0 (about 10 once the lag has been 5 s for a while), and stays: orders confirmed in Virginia that Frankfurt never received. Press **Bring back online**: they arrive, and **Conflicts** on both databases jumps.
4. Choose **Both regions · sync** under **Writes go to**.
   Every pink write now goes on to the other region's database before the answer. **Write wait** on each app rises from 10 ms to 100 ms, and **Answer time** on both customer parts to about 120 ms. **Not yet copied** falls to 0, and **Conflicts** stops climbing once the copies already on their way have arrived. Now fail either database: orders fail on both continents, because a synchronous write has no second region to wait for.
5. Press **Bring back online** on the failed database, then choose **Item's home region · async** under **Writes go to**.
   Every product's stock now belongs to one region. About half the orders are for a product homed across the ocean, so the app forwards them: **Forwarded / s** on each app is about 1. **Answer time** on each customer part moves between the 30 of local writes and the 120 of forwarded ones, about 75 ms on average. **Conflicts** stops climbing once the copies already on their way have arrived, while **Not yet copied** on each database keeps rising and falling as before: a home region removes conflicts, not the RPO.

## Sources

- [How DynamoDB global tables work (AWS docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/V2globaltables_HowItWorks.html): replica tables (one per Region), MREC default with asynchronous copies typically within a second, last writer wins per item, MRSC in exactly three Regions with witness, RPO zero, ReplicatedWriteConflictException, 99.999% SLA, ReplicationLatency, Streams, transactions atomic only in one Region
- [Write modes with DynamoDB global tables (AWS docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-global-table-design.prescriptive-guidance.writemodes.html): write to any Region, one Region, or your Region; follow-the-sun Region changes
- [Evacuation processes (AWS docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-global-table-design.prescriptive-guidance.evacuation.html): unpropagated MREC writes held, not lost; later writes suppress them
- [Request routing with global tables (AWS docs)](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-global-table-design.prescriptive-guidance.request-routing.html): local endpoints, Route 53 failover routing, 60 s TTL typical, compute-layer forwarding, anycast via Global Accelerator
- [Latency-based routing (Amazon Route 53 docs)](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy-latency.html): answer with the Region of lowest latency
- [How Amazon Route 53 determines whether a health check is healthy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-failover-determining-health-of-endpoints.html): 10 or 30 second intervals, healthy while more than 18% of checkers agree
- [Dynamo (Apache Cassandra docs)](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html): LOCAL_QUORUM and EACH_QUORUM, last write wins
- [Hints (Apache Cassandra docs)](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/hints.html): hints on the coordinator, write_request_timeout 2 s, max_hint_window 3 hours, best effort
- [src/java/org/apache/cassandra/db/rows/Cells.java (cassandra-5.0)](https://github.com/apache/cassandra/blob/cassandra-5.0/src/java/org/apache/cassandra/db/rows/Cells.java): reconcile rules for timestamps and ties
