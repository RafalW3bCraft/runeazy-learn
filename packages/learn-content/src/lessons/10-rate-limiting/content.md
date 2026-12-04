## Overview

**Rate limiting** caps how many requests each client can make in a given time. If a client goes over the limit, the extra requests are rejected quickly instead of reaching your servers.

Every server has a maximum load. Without a limit, one buggy script or scraper can use all of it and the service fails for everyone. A rate limiter protects normal users from heavy ones.

## How it works

- **Token bucket:** each client has a bucket that refills at a steady rate (say 3 tokens per second) up to a maximum size, the burst. Each request spends one token; an empty bucket means the request is rejected.
- **Leaky bucket:** requests enter a queue that drains at a fixed rate, smoothing traffic into an even flow. When the queue is full, new requests are dropped.
- **Fixed vs sliding window:** a fixed window counts requests per clock minute, which is simple but allows double the limit around the boundary. A sliding window counts the last 60 seconds from now, which is fairer.
- **Keys:** limits are tracked per API key, per user, or per IP address. The right key throttles one abuser without affecting everyone else.
- **HTTP 429 and Retry-After:** a rejected request gets status 429 Too Many Requests, often with a Retry-After header telling the client when to try again. On a 429, wait for Retry-After. Without one, back off exponentially with random jitter, so thousands of clients do not all retry in the same second.
- **Distributed limits:** with many API servers, each one must see the same counts. Counters usually live in a shared, fast store like Redis so the limit holds across the whole fleet.

## Real world

GitHub's REST API gives each user a request quota per hour and reports what is left in headers such as `X-RateLimit-Remaining`. Stripe also limits API requests and returns 429 when you exceed them. Nginx (`limit_req`), Cloudflare, and AWS API Gateway can all throttle traffic before it reaches your servers.

## Try it

1. With the defaults, watch the **BOT / SCRAPER** send 10 req/s. Only about 3 per second get through; the rest turn red at the **RATE LIMITER** and **Blocked (429) / s** sits around 7. **Normal user success** stays near 100%.
2. Turn **Rate limiter on** off. **API load** jumps above 8 per s, the **API SERVER** starts failing every request, and **Normal user success** drops. The bot hurt everyone.
3. Turn the limiter back on, then raise **Allowed per client** to 10. The bot now gets 10 req/s through, which still overloads the API. A limit only works if it is set below what the server can handle.
4. Set **Allowed per client** to 1. The normal user sends about 1.5 req/s, so now they get some 429s too. Raise **Burst allowance** to 10 and set **Bot speed** to 0 to watch **Bot tokens left** fill up to the burst size.
5. Put **Allowed per client** back to 3, **Burst allowance** to 5 and **Bot speed** to 10. Click **RATE LIMITER** and press **Simulate failure**. Here the limiter fails open: all traffic goes straight to the API, just like turning it off. Press **Bring back online** or **Reset** to recover.

## Sources

- [GitHub Docs, Rate limits for the REST API](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api): 60 requests an hour per originating IP without authentication, 5,000 for an authenticated user; 403 or 429 with x-ratelimit-remaining 0; the x-ratelimit headers, reset in UTC epoch seconds; do not retry before the reset; integrations may be banned; values can vary across regions
- [Stripe docs, Rate limits](https://docs.stripe.com/rate-limits): 429 Too Many Requests when limits are exceeded
- [NGINX, ngx_http_limit_req_module](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html) and [its source](https://github.com/nginx/nginx/blob/master/src/http/modules/ngx_http_limit_req_module.c): the leaky bucket method; rate and burst kept in thousandths; excess = excess - rate x ms / 1000 + 1000; a red-black tree and an LRU queue; rejects with 503 unless limit_req_status is set
- [Redis docs, INCR](https://redis.io/docs/latest/commands/incr/): rate limiter patterns with INCR and EXPIRE, the leaked-key race, and the Lua or MULTI fix
