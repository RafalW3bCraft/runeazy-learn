## Overview

Computers on the internet find each other by **IP addresses** like `203.0.113.10`. People remember **names** like `shop.example.com`. **DNS** (the Domain Name System) is the internet's phone book: it turns a name into an address.

Every visit to a website starts with this lookup, before the browser can send a single request to the server. If DNS breaks, a perfectly healthy website becomes unreachable.

## How it works

- **Resolver:** your browser asks a recursive resolver (run by your ISP, or a public one like 8.8.8.8) to find the address. The resolver does the legwork and caches what it learns.
- **Root, TLD and authoritative servers:** on a cold lookup, the resolver asks a root server where to find `.com`, asks the `.com` TLD server where to find `example.com`, then asks example.com's authoritative server for the actual IP.
- **TTL:** every DNS answer carries a time to live. Until it expires, anyone holding the answer can reuse it without asking again. A "no such name" answer (NXDOMAIN) is cached too, for a time set in the zone's SOA record, so create a record before anything links to it.
- **Caching layers:** answers are cached in the browser, the operating system and the resolver. Most lookups never leave your machine or your ISP.
- **The trade-off:** a long TTL means fewer lookups and less load, but when you change a record, old answers linger until they expire. A short TTL lets changes spread fast but costs more lookups.

## Real world

There are 13 named root server identities (a.root-servers.net to m.root-servers.net), run by 12 organisations, but each one is answered by many server instances around the world: 2,047 in all on 4 December 2026, so no single box carries the load.

DNS outages hurt. In October 2016, a large DDoS attack on the DNS provider Dyn made sites such as Twitter, Spotify and Reddit unreachable for many users, even though their own servers were running fine.

## Try it

1. Press play and watch the first visit. A purple **DNS lookup** goes to the **DNS RESOLVER**, then a yellow **Page request** goes to the **WEB SERVER** and a green **Page response** comes back.
2. Turn off **Browser remembers DNS answers**. Now every visit does a purple lookup first, and **Needed a DNS lookup** climbs toward 100%.
3. Turn it back on and drag **Answer valid for (TTL)** to 15s. Purple lookups become rare and **Needed a DNS lookup** drops. Drag it to 1s and they come back.
4. Drag **Answer valid for (TTL)** back to 15s, then click the **DNS RESOLVER** and press **Simulate failure**. Pages keep loading while the browser's saved answer is still valid. Once the TTL runs out, lookups flash red, **Failed lookups** climbs and **Page loads / s** falls to 0, even though the web server is fine.
5. Press **Bring back online**, or **Reset** to start fresh.

## Sources

- [root-servers.org](https://root-servers.org/): 13 root name servers operated by 12 independent organisations; 2,047 operational instances as of 2026-12-04
- [IANA, Root Servers](https://www.iana.org/domains/root/servers): hundreds of servers in many countries, configured as 13 named authorities
- [RFC 2308, Negative Caching of DNS Queries (March 1998)](https://www.rfc-editor.org/rfc/rfc2308): a negative answer's TTL is the minimum of the SOA MINIMUM field and the SOA's own TTL (sections 3 and 5)
- [Krebs on Security, DDoS on Dyn Impacts Twitter, Spotify, Reddit (21 October 2016)](https://krebsonsecurity.com/2016/10/ddos-on-dyn-impacts-twitter-spotify-reddit/): outages for Dyn customers including Twitter, SoundCloud, Spotify and Reddit; Flashpoint reported a Mirai-based botnet
- [NLnet Labs, Unbound timeout information](https://www.nlnetlabs.nl/documentation/unbound/info-timeout/) and [unbound.conf(5)](https://unbound.docs.nlnetlabs.nl/en/latest/manpages/unbound.conf.html): 400 ms RTT band, 376 ms for an unknown server, exponential backoff, probing past 12 seconds, infra-host-ttl 900, infra-cache-max-rtt 120 seconds
- [Chromium, net/dns/host_resolver_manager_job.cc and host_cache.cc](https://github.com/chromium/chromium/tree/main/net/dns): kMinimumTTLSeconds = kCacheEntryTTLSeconds = 60 for DNS results, 60 s for system lookups; network-change staleness and EvictOneEntry
