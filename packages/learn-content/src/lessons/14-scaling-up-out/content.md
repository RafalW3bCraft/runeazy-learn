## Overview

One server can only answer so many requests a second. *Client & Server* ended at that limit: past it, requests wait in line, and then they are turned away. When a site grows, it needs more **capacity**, and there are two ways to get it.

**Scaling up** (vertical scaling) means moving the same server to a bigger machine: more CPU cores, more memory. **Scaling out** (horizontal scaling) means running several machines of the same size side by side and sharing the requests between them.

In this lesson the shop's app servers run **Node.js** behind **NGINX**. The machine sizes and prices are made up for the lesson, so do not read them as any cloud provider's price list.

## How it works

- **Capacity:** the number of requests one machine can answer each second, measured with a load test. Here a Medium machine (4 cores, 8 GB of memory) answers about 200 a second.
- **Scaling up:** move the same server to a bigger machine, with no code changes. The resize usually means a restart, so with one server the site is offline for a few minutes.
- **Where scaling up stops:** there is a biggest machine you can rent, and near the top each step costs more for the power it adds. It is also still one machine: when it fails, everything is down.
- **Scaling out:** run several identical machines behind a **load balancer**, the part that shares requests between them (the next topic). To grow you add a machine, and when one fails the others keep answering.
- **Stateless servers:** scaling out only works if any machine can answer any request. Whatever the site must remember between requests, such as who is logged in or an uploaded file, has to live in a shared store, not on one machine.
- **How many machines:** divide the peak you expect by what one machine answers, round up, and add one spare. A peak of 500 a second on machines that answer 200 each needs 3, plus 1 spare: 4.
- **The database:** every app server reads and writes the same data, so the database is usually the hardest part to scale out. *Replication* and *Sharding* cover how. Each app server also keeps its own pool of database connections, so scaling out multiplies them; a pooler such as PgBouncer keeps the total under the database's limit.

## Real world

Most teams do both, in order. They scale up first, because one resize is far less work than changing how the system is built. They scale out when one machine is too small, or when one machine failing has become too costly.

Scaling out is not free either. It needs a load balancer, a way to put the same code on every machine, and a shared store for sessions and files. In return, cloud providers can add and remove machines automatically as traffic rises and falls, which a single big machine cannot do.

## Try it

1. Press play and watch a few requests. Yellow **Request** packets travel from **CUSTOMERS** through the **LOAD BALANCER** to **APP SERVER 1**, a blue **Database query** goes to the **DATABASE** and back, and a green **Response** returns. Everything is slowed down so you can see it: one Medium machine answers 4 requests a second here. With 3 visitors a second, **Answered / s** is about 3 and **Turned away / s** stays at 0.
2. Drag **Visitors** to 10 per second. **Total capacity** is still 4 / s, so **Answered / s** stops at about 4 and **Turned away / s** climbs to about 6. Red **Turned away** packets go back to the customers: one machine has a limit.
3. Scale up: set **Machine size** to Extra large. The one machine now answers 16 a second: **Total capacity** shows 16 / s and **Turned away / s** reads 0. **Monthly cost** went from $90 to $450: four times the capacity for five times the price. **Lost if one machine fails** still says 100%.
4. Click **APP SERVER 1** and press **Simulate failure**. Every request flashes red at the dead machine. **Answered / s** drops to 0 and **Total capacity** shows 0 / s: the biggest machine you can buy is still one machine. Press **Bring back online** when you have seen it.
5. Scale out: set **Machine size** to Medium and **Number of machines** to 4, then fail **APP SERVER 1** again. Four Medium machines have the same 16 / s as one Extra large, and **Monthly cost** is $360, not $450. With one of them down, **Lost if one machine fails** says 25%, **Total capacity** shows 12 / s, and that still covers 10 visitors: **Answered / s** settles at about 10 and **Turned away / s** at 0. Only the requests the dead machine was holding are lost.

## Sources

- [Nick Craver, Stack Overflow: The Architecture, 2016 Edition (17 February 2016)](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/): 209,420,973 HTTP requests and 66,294,789 page loads on 9 February 2016; 4 HAProxy load balancers terminating TLS; 11 web servers, 9 primary and 2 dev/meta; down to needing only 1 web server, kept for rolling builds, headroom and redundancy; 2 Redis servers at about 160 billion ops a month under 2% CPU; 2 SQL Server clusters with replicas in New York and Colorado; question pages in 22.71 ms on average
- [Nick Craver, Stack Overflow: The Hardware, 2016 Edition (29 March 2016)](https://nickcraver.com/blog/2016/03/29/stack-overflow-the-hardware-2016-edition/): web servers with dual 12-core E5-2690v3 and 64 GB; SQL Server R720xd with dual 12-core E5-2697v2 and 384 GB; Redis with 256 GB; "Is this a scale up or scale out problem?"
- [Redis docs, GETEX](https://redis.io/docs/latest/commands/getex/) and [PostgreSQL source, proc.c](https://github.com/postgres/postgres/blob/master/src/backend/storage/lmgr/proc.c): GETEX since 6.2.0; one PGPROC per allowed connection on a free list, and "sorry, too many clients already" when it is empty
