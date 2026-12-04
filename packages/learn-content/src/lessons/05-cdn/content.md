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

## Sources

- [Netflix, Open Connect Overview (PDF; 2016, 2019)](https://openconnect.netflix.com/Open-Connect-Overview.pdf): begun in 2011; OCAs in internet exchange points and free to qualifying ISPs; OCAs report health, learned BGP routes and stored files to cache control services in AWS; playback services check authorisation and licensing; a steering service picks OCAs by URL; off-peak fill windows from predicted viewing; OCAs fill from each other; OCAs store no client data
- [Netflix, How Netflix works with ISPs around the globe (17 March 2016)](https://about.netflix.com/en/news/how-netflix-works-with-isps-around-the-globe-to-deliver-a-great-viewing-experience): Open Connect delivers 100% of Netflix video; essentially everything before play happens in AWS
- [Netflix, Open Connect: celebrating a decade (14 December 2022)](https://about.netflix.com/en/news/open-connect-celebrating-a-decade-of-smooth-and-efficient-streaming) and [Greg Peters, MWC 2023 keynote (28 February 2023)](https://about.netflix.com/en/news/co-ceo-greg-peters-keynote-address-to-the-2023-mobile-world-congress): 18,000 servers in 6,000 locations and 175 countries; over $1 billion spent on Open Connect
- [Cloudflare docs: Cache-Control](https://developers.cloudflare.com/cache/concepts/cache-control/), [error 521](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-521/) and [CDN reference architecture](https://developers.cloudflare.com/reference-architecture/architectures/cdn/): stale-if-error on 500, 502, 503 and 504, not 404; 521 when the origin refuses connections; one IP address announced from many locations (anycast)
- [NGINX, ngx_http_core_module](https://nginx.org/en/docs/http/ngx_http_core_module.html#etag): etag on and if_modified_since exact by default
