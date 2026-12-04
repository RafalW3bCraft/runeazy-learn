## Overview

A reverse proxy is the one server the outside world talks to. It accepts the request, decides which private server should handle it, rewrites the path if needed, forwards it, and relays the answer. Here NGINX serves shop.example.com and sends `/api/` to an orders API, `/assets/` to a MinIO bucket and everything else to a web app. Two lines of its config decide whether a request gets 200, the API’s 404 or NGINX’s own 502.

## How it works

- **Prefix locations pick the upstream:** NGINX compares the request path with every prefix `location` and remembers the longest match, so `/api/orders` goes to `location /api/` and not to `location /`. It then checks regular-expression locations in file order and uses the first match, unless the prefix match was marked `^~` or was an exact `=` match. `location /` matches every path, so it is the fallback.
- **The proxy_pass URI decides the path:** if `proxy_pass` includes a URI, even just a trailing `/`, the part of the path that matched the location is replaced by it: `proxy_pass http://orders_api/;` turns `/api/orders` into `/orders`. Without a URI the path is passed exactly as the client sent it. Forgetting that one slash sends `/api/orders` to an API that only knows `/orders`: 2 of the 4 requests here become 404.
- **404 versus 502:** a 404 with `upstream=10.0.1.5:8080` in the access log means the upstream was reached and has no such route: check the path. A 502 with `connect() failed (111: Connection refused)` in the error log means NGINX could not reach the upstream at all: check the process, port or network. A 504 means the upstream took longer than `proxy_read_timeout` (60 s by default) to answer.
- **Forwarded headers and trust:** the upstream’s connection comes from NGINX, so the client’s address travels in `X-Forwarded-For`, which `$proxy_add_x_forwarded_for` appends to. NGINX sends `Host` set to the proxy_pass host unless you set `proxy_set_header Host $host`. Clients can forge these headers, so the upstream should trust them only on connections from the proxy, and its port should not be reachable from outside.

## Try it

1. Press play at the defaults: the /api/ prefix is stripped and the orders API is running. Four requests pass through NGINX. The API receives /orders and /cart, the bucket /shop-assets/app.js, the web app /. **Correct responses** reads 4.
2. Turn off **Strip the /api/ prefix**. The two API requests now arrive as /api/orders and /api/cart and come back 404 from the API. **Correct responses** reads 2 and **Not found (404)** 2.
3. Turn **Strip the /api/ prefix** back on and turn off **Orders API running**. The API requests are refused at the connection and NGINX answers 502 itself; assets and pages still work. **Correct responses** reads 2 and **Bad gateway (502)** 2.

## Sources

- [Module ngx_http_proxy_module (nginx.org)](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass): proxy_pass with a URI replaces the matched part of the normalized URI, without one passes it as sent; default `Host $proxy_host` and `Connection close`; proxy_read_timeout and proxy_connect_timeout 60s; Date and Server not passed from the upstream; `$proxy_add_x_forwarded_for` appends `$remote_addr`
- [Module ngx_http_core_module: location (nginx.org)](https://nginx.org/en/docs/http/ngx_http_core_module.html#location): longest matching prefix remembered, then regular expressions in order of appearance, `^~` and `=` modifiers
- [How nginx processes a request (nginx.org)](https://nginx.org/en/docs/http/request_processing.html): the Host header picks the server block; prefix locations regardless of order, then regex in order
- [Module ngx_http_upstream_module: embedded variables (nginx.org)](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#variables): `$upstream_addr` and `$upstream_status`
- [nginx/nginx src/http/ngx_http_upstream.c (master)](https://github.com/nginx/nginx/blob/master/src/http/ngx_http_upstream.c): "connect() failed" logged while "connecting to upstream"; a connection error becomes 502 Bad Gateway and a timeout, logged as "upstream timed out", becomes 504
- [Usage Statistics and Market Share of Web Servers, December 2026 (W3Techs, 4 December 2026)](https://w3techs.com/technologies/overview/web_server): Nginx on 29.6% of websites, second to Cloudflare Server
