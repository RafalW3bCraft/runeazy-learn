## Overview

Cloud CDN stores responses from the backends of an external Application Load Balancer in Google's edge caches. Which responses it stores is set by the backend's cache mode, and for how long by TTL settings and the origin's Cache-Control headers. Here one cache location serves a shop at 2,000 requests a second: 1,500 for product images that carry no caching headers, 400 for a price API that sends max-age=60, and 100 for an account page marked private. You choose the cache mode, the default TTL and whether the origin adds max-age to images.

The traffic is this example's. The model is one cache location in a steady state: every cached URL is already stored, nothing is evicted, each cached URL costs the origin one revalidation per TTL, and a request answered from an expired copy during revalidation counts as a hit.

## How it works

- **The cache mode decides what is stored:** each backend with Cloud CDN has one of three cache modes. CACHE_ALL_STATIC is the default, USE_ORIGIN_HEADERS leaves every decision to the origin, and FORCE_CACHE_ALL stores every successful response.
- **Static types need no headers:** in CACHE_ALL_STATIC, Cloud CDN reads the Content-Type header and caches images, video, audio, fonts, CSS, JavaScript and PDF even when the origin sends no caching directives. HTML and JSON are cached only when the origin sets max-age, s-maxage or Expires, and a response marked private or no-store is not cached.
- **Origin headers mode needs headers:** USE_ORIGIN_HEADERS caches only responses with valid caching directives. The rest take a full trip to the origin on every request: here the 1,500 image requests a second, so the cache hit ratio falls from 95% to 20%.
- **Force cache all ignores private:** FORCE_CACHE_ALL ignores private and no-store and replaces the origin's TTL with the default TTL. One user's account page is cached under its URL and served to the other 100 requests a second, and prices marked max-age=60 are kept for 3,600 seconds.
- **TTL settings bound the lifetime:** the default TTL, 3,600 seconds, applies to static content that arrives without an origin TTL, and to everything in FORCE_CACHE_ALL. The max TTL, 86,400 seconds, caps an origin TTL in CACHE_ALL_STATIC. The client TTL, 3,600 seconds, caps the max-age sent to browsers. None of the three applies in USE_ORIGIN_HEADERS.
- **Expired entries are revalidated:** when an entry passes its TTL, Cloud CDN asks the origin whether it changed. Serve while stale, 86,400 seconds by default, answers users from the expired copy meanwhile. In this model 18,000 images at a TTL of 3,600 seconds cost 5 revalidations a second, and 300 at 60 seconds.

## Try it

1. Press play at the defaults: CACHE_ALL_STATIC with a default TTL of 3600 s. **Requests reaching origin** reads 106/s and **Cache hit ratio** 95%.
2. Set **Cache mode** to USE_ORIGIN_HEADERS. **Cache hit ratio** falls to 20% and **Requests reaching origin** reads 1601/s.
3. Switch on **Images send max-age**. **Image TTL** reads 3600 s and **Cache hit ratio** is back at 95%.
4. Set **Cache mode** to FORCE_CACHE_ALL. **Private pages from cache** reads 100/s and **API TTL** 3600 s.

## Sources

- [Caching overview (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/caching): the three cache modes; static content types by Content-Type; text/html and application/json not cached without explicit headers; private, no-store and Set-Cookie block caching except that FORCE_CACHE_ALL ignores Cache-Control; default values for caching; expiration and validation
- [Change cache modes (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/using-cache-modes): CACHE_ALL_STATIC is the default; USE_ORIGIN_HEADERS responses without valid caching headers take a full trip to the origin on every request; FORCE_CACHE_ALL ignores private and no-store and should be enabled only on backends that serve no private or dynamic content
- [Change TTL settings and overrides (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/using-ttl-overrides): default TTL 3600 seconds, max TTL 86,400 seconds, client TTL 3600 seconds, each up to 1 year; when each is used; none can be set in USE_ORIGIN_HEADERS
- [Serve stale content (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/serving-stale-content): expired content is served while Cloud CDN revalidates asynchronously; default 86,400 seconds, maximum 604,800 seconds, 0 disables it
- [Cloud CDN overview (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/overview): cache hits, cache misses and the cache hit ratio; caching is reactive and per cache; eviction and expiration
- [Logs and metrics for caching (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/logging): statusDetails values response_from_cache, response_from_cache_validated and response_sent_by_backend
- [Cache invalidation overview (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/cache-invalidation-overview): invalidation removes cached content before it expires; up to 500 requests a minute per project, each taking effect in about 10 seconds
- [Troubleshoot Cloud CDN (Cloud CDN docs)](https://docs.cloud.google.com/cdn/docs/troubleshooting-steps): the Age header on responses served from cache; what to do when private content was cached
