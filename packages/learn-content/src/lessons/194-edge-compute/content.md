## Overview

Edge computing runs your code in the data centre nearest each user instead of in one region. Here a **Cloudflare Worker** serves a shopper in London from Cloudflare’s London data centre, 5 ms away, while the shop’s PostgreSQL database stays in Ashburn, Virginia, about 80 ms away. Whatever the Worker can answer from data in the same building is fast; every query to the database pays the full distance, so code that makes several queries can be faster running next to the database instead.

## How it works

- **Run code where the request lands:** One `wrangler deploy` puts the script in every Cloudflare data centre, and anycast sends each request to the nearest one. The Worker runs in a V8 isolate that starts in milliseconds, with capped CPU time per request, 128 MB of memory per isolate and no local disk.
- **Answer from data at the edge:** Workers KV and the cache keep read-mostly data in each location, so reading a feature flag takes about a millisecond. KV is eventually consistent: a write can take 60 seconds or more to be seen everywhere. A page that needs only such data is served in 5 ms.
- **Every database query pays the distance:** Each sequential query from London to Ashburn is an 80 ms round trip, so one query costs 85 ms and three cost 245 ms. Parallel queries help a little; fewer round trips help most.
- **Place the code near its data:** With `[placement] mode = "smart"`, Cloudflare runs the Worker near the back end it talks to when that is faster. The request crosses the ocean once and three queries take about 2 ms each: 91 ms instead of 245 ms.

## Try it

1. Press play at the defaults: the Worker runs at the edge and makes one database query, 80 ms away. The request reaches London, reads a flag locally, crosses to Ashburn once for the query and comes back. **Response latency** reads 85 ms.
2. Set **Database queries** to 0. The Worker answers from the flag it read in the same data centre and never leaves London. **Response latency** reads 5 ms.
3. Set **Database queries** to 3. Three queries cross the Atlantic one after another. **Response latency** reads 245 ms and **Long round trips** 3.
4. Keep 3 queries and turn off **Run at the edge**. The request is forwarded once to the Worker near the database, which runs the three queries locally. **Response latency** reads 91 ms and **Long round trips** 1.

## Sources

- [How Workers works (no date shown)](https://developers.cloudflare.com/workers/reference/how-workers-works/): Workers run in V8 isolates, many in one runtime process, in whichever Cloudflare data centre receives the request
- [Placement (no date shown)](https://developers.cloudflare.com/workers/configuration/placement/): Workers run near where the request was received by default; `[placement] mode = "smart"` analyses request duration across locations and forwards requests to a significantly faster location
- [How KV works (no date shown)](https://developers.cloudflare.com/kv/concepts/how-kv-works/): KV is eventually consistent and caches popular values per location; changes may take 60 seconds or more to be visible in other locations
- [Read key-value pairs (no date shown)](https://developers.cloudflare.com/kv/api/read-key-value-pairs/): `cacheTtl` defaults to 60 seconds, minimum 30
- [Limits (no date shown)](https://developers.cloudflare.com/workers/platform/limits/): CPU time per HTTP request (10 ms Free; 30 s default, up to 5 min Paid) and 128 MB memory per isolate
- [fs (Cloudflare Workers Node.js APIs)](https://developers.cloudflare.com/workers/runtime-apis/nodejs/fs/): the only file system is an in-memory virtual one whose /tmp is per request
- [Cloud Computing without Containers (9 November 2018)](https://blog.cloudflare.com/cloud-computing-without-containers/): isolates start in about 5 ms; one process runs thousands of isolates
- [A Brief Primer on Anycast (21 October 2011)](https://blog.cloudflare.com/a-brief-anycast-primer/): every Cloudflare data centre listens on the same IP addresses and the network routes users to the nearest one
- [Cloudflare Global Network (no date shown)](https://www.cloudflare.com/network/): 348 cities
- [cloudflare/workerd README](https://github.com/cloudflare/workerd): workerd is the open-source (Apache-2.0) runtime behind Cloudflare Workers
- [Cloudflare Durable Objects (no date shown)](https://developers.cloudflare.com/durable-objects/): storage that lives with the object is strongly consistent
