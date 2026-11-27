## Overview

A browser keeps responses in its HTTP cache and decides on every use whether it may reuse them. The rules are in RFC 9111: a stored response is fresh while its age is below its max-age, and a fresh response is used without asking the server. Once stale, the browser asks the server with the stored ETag, and the server either answers 304 Not Modified with no body or sends the new file. Here a shop page loads its 120 KiB script, served by NGINX, six times in three minutes. You choose the Cache-Control header, the max-age and whether a new version is deployed 10 s in.

## How it works

- **Fresh or stale:** the browser compares the stored response’s age with `max-age`. Younger than max-age means fresh: no request at all, shown in DevTools as `(disk cache)`. At max-age=60 an app.js stored at 0 s is fresh at 30 s and stale at exactly 60 s.
- **Revalidation with ETag:** NGINX sends `ETag: "6741c2a0-1e000"`, its file modification time and size in hex. A stale copy is not thrown away: the browser sends `If-None-Match` with that value, and NGINX answers `304 Not Modified` with no body when the file has not changed. The 304 saves the 120 KiB, not the round trip, and restarts the stored copy’s age.
- **no-cache is not no-store:** `no-cache` lets the browser store the response but makes it check with the server before every use: 6 requests and 5 304s in six visits, but only 120 KiB. `no-store` keeps nothing: 6 full downloads, 720 KiB.
- **Old copies after a deploy:** a fresh copy is never checked, so a deploy reaches each browser only when its copy goes stale. With max-age=180 and a deploy at 10 s, 5 of 6 visits run the old script.
- **Hashed file names:** name each build’s file after its content, `app.3f9c2e1a.js`, and serve it with `max-age=31536000, immutable`. A deploy changes the name in `index.html` (served with `no-cache`), so browsers download the new file once and never run an old one: 0 old copies and 2 requests in six visits.

## Try it

1. Press play at the defaults: Cache-Control max-age=60, no deploy. Fresh visits are answered by the browser cache, stale ones by a 304 from NGINX. **Origin requests** reads 3 and **Cache hits** 3.
2. Turn on **Deploy v2 at 10 s**. The visit at 30 s still runs v1 from the cache; at 60 s the ETag check brings v2. **Old copies** reads 1 and **KiB sent** 240.
3. Keep the deploy on and set **max-age** to 180 s. Every visit after the first is a fresh hit on v1. **Old copies** reads 5 and **Origin requests** 1.
4. Keep the deploy on and set **Cache-Control** to hashed, immutable. The deploy brings a new file name, downloaded once and then served from the cache. **Old copies** reads 0 and **Origin requests** 2.
5. Turn the deploy off and set **Cache-Control** to no-cache. Every visit goes to NGINX, but after the first only a 304 comes back. **Origin requests** reads 6 and **304 answers** 5.

## Sources

- [RFC 9111: HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111.html)
- [RFC 8246: HTTP Immutable Responses](https://www.rfc-editor.org/rfc/rfc8246.html)
- [NGINX: the etag directive](https://nginx.org/en/docs/http/ngx_http_core_module.html#etag)
- [NGINX: add_header and expires](https://nginx.org/en/docs/http/ngx_http_headers_module.html)
- [MDN: Cache-Control](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cache-Control)
