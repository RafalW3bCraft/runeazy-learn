## Overview

Azure Cosmos DB lets an account pick one of five consistency levels: strong, bounded staleness, session, consistent prefix and eventual. The level decides what a read in one region can return after a write in another, what a read costs in request units (RU), how long writes take and how much data a region outage can lose. Here a cart API writes carts in West US 2, the account's single write region, and East US 2 is a read region. A network blip leaves East US 2 behind by a delay you set. Two clients read the cart in East US 2: the same user's session, whose session token arrives in a cookie, and another client with no token. You choose the level, the delay and the bounded staleness time bound T. The 50 writes a second, 10,000 RU/s and 1 KB carts are this example's numbers; the model treats the delay as one number for the region and, for strong, as East US 2 not acknowledging writes.

## How it works

- **Five levels trade freshness for speed:** strong reads always return the latest committed write. Bounded staleness lets a region lag by at most K versions or T seconds. Session guarantees a client its own writes, consistent prefix never shows a transactional batch half applied, and eventual promises only that replicas converge. Every level except strong commits a write to 3 of 4 replicas in the write region and copies it to other regions asynchronously.
- **Session tokens give read your writes:** after each write the client gets a session token. A read carrying it is served only by a replica that has caught up to it; otherwise the client retries other replicas and then other regions. With East US 2 120 s behind, the same session reads cart v8 from West US 2, while the other client, with no token, reads a cart 120 s old, as under eventual.
- **Strong and bounded reads cost double:** strong and bounded staleness read 2 of the 4 replicas in the region, the others read 1. A point read of a 1 KB item costs 1 RU at session, consistent prefix or eventual and 2 RU at strong or bounded staleness, so 10,000 RU/s serves 10,000 or 5,000 reads a second.
- **Bounded staleness caps the lag:** with more than one region, K is at least 100,000 writes and T at least 300 seconds. If a region falls further behind than the bound, Cosmos DB throttles writes to that partition until it catches up. At a 600 s delay and T = 300 s, all 50 writes a second are held back and readers see data at most 300 s old.
- **Strong writes wait for every region:** a strong write commits only when every region acknowledges it, so its p99 latency is 2 x the round trip between the farthest regions + 10 ms: 2 x 68 + 10 = 146 ms here, against under 10 ms for the other levels. With only two regions there is no dynamic quorum, so this model holds every write while East US 2 is behind. Accounts with multi-region writes cannot use strong.
- **Weaker levels can lose more on failover:** if a region is lost, strong loses nothing, bounded staleness up to K versions or T seconds of writes, and session, consistent prefix and eventual up to 15 minutes. Raising T to 900 s stops the throttling but allows 600 s of staleness and a 900 s RPO.

## Try it

1. Press play at the defaults: Session, East US 2 120 s behind, T = 300 s. **Other reader lag** reads 120 s and **Session reader lag** 0 s.
2. Set **Consistency level** to Bounded staleness. **Read RU per 1 KB read** reads 2 RU and **Session reader lag** 120 s.
3. Set **Replication delay** to 600 s. **Writes held back** reads 50/s and **Other reader lag** 300 s.
4. Set **Staleness bound T** to 900 s. **Writes held back** reads 0/s, **Other reader lag** 600 s and **RPO if region lost** 900 s.

## Sources

- [Consistency levels in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels): the five levels; strong commits in every region, dynamic quorum needs three or more regions; bounded staleness K and T, write throttling past the bound, minimums 100,000 writes or 300 seconds for multi-region accounts; session tokens and retries; strong and bounded staleness read 2 of 4 replicas at twice the RU; write latency 2 x RTT + 10 ms; RPO per level; no strong with multiple write regions
- [Manage consistency levels in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/how-to-manage-consistency): default level, per-request overrides that can only relax it, passing session tokens between web servers, ReadConsistencyStrategy (preview)
- [Request Units in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/request-units): a point read of a 1 KB item costs 1 RU; strong and bounded staleness reads take about twice the RU; RU/s are provisioned in every region
- [Multi-region writes in Azure Cosmos DB (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/cosmos-db/multi-region-writes): hub region, keeping traffic local, no strong consistency, session tokens on writes
- [Reliability in Azure Cosmos DB for NoSQL (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/reliability/reliability-cosmos-db): strong with two regions and bounded staleness past its window lose write availability in a region outage
- [Azure network round-trip latency statistics (Microsoft Learn)](https://learn.microsoft.com/en-us/azure/networking/azure-network-latency): West US 2 to East US 2, 68 ms median round trip
