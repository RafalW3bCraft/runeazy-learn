## Overview

A **CDN** (Content Delivery Network) is a network of servers spread around the world that keep copies of your files. Instead of every user fetching images, video and scripts from your one data centre, they get them from a server nearby.

Distance matters. Data cannot travel faster than light through fibre, so a round trip across the world adds real delay. Serving from a nearby copy makes pages load faster everywhere and takes a huge load off your own servers.

## How it works

- **Edge and PoP:** a CDN has many points of presence (PoPs) in cities worldwide. Each holds edge servers, and users are routed to a nearby one.
- **Origin:** your own server is the origin, the source of truth. An edge only goes back to the origin when it lacks a fresh copy of a file.
- **TTL and Cache-Control:** the origin's `Cache-Control` header tells edges how long a file stays fresh, for example `max-age=86400` for one day. After that, the edge fetches or revalidates it.
- **Invalidation and purge:** if you change a file before its TTL ends, you can purge it from the CDN. Many teams avoid this by putting a version in the filename, like `app.3f9a.js`.
- **Static vs dynamic content:** images, CSS, JavaScript and video are the same for everyone and cache well. Personalised pages, like a shopping cart, usually pass through to the origin. An edge stores each copy under a key, usually host, path and query string. A `Vary` header or a cookie in the key splits one file into many copies, and the hit rate falls.

## Real world

Major CDNs include Cloudflare, Akamai, Amazon CloudFront and Fastly. Cloudflare alone runs data centres in hundreds of cities. Netflix built its own CDN, Open Connect, and places its caching servers inside internet providers' networks so most video never crosses the wider internet. Many CDNs also offer tiered caching (an origin shield): one more cache layer between the edges and the origin, so a miss at many edges becomes one origin request.

## Try it

1. Press play. Each region's users send a yellow **Request** to their nearby edge. The first request for a file continues to the **ORIGIN SERVER** and returns orange (**From far origin**). Later ones return green (**From nearby edge**). Watch **Served from this edge** rise on each edge and **Average load time** fall for each group of users.
2. Turn off **CDN caching**. Every request travels to the origin and back in orange. **Average load time** climbs and **Origin requests / s** matches **Traffic**.
3. Turn it back on and drag **Edge keeps files for (TTL)** down to 2s. Copies expire quickly, so more orange trips and more **Origin requests / s**. Drag it to 30s and green takes over.
4. Click **EDGE · FRANKFURT** and press **Simulate failure**. European users are routed to another edge further away, and **Average load time** goes up. Press **Bring back online**.
5. Fail the **ORIGIN SERVER**. Files still fresh at the edges keep arriving green, but every miss flashes red and **Failed requests** climbs. Press **Reset** when done.
