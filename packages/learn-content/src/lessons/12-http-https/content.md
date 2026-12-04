## Overview

**HTTP** is the language browsers and servers speak. A request and a response are short messages with the same shape: a first line, some **headers**, and sometimes a **body**.

On its own, HTTP travels as readable text. Every machine on the path between you and the server, such as a café's Wi-Fi router or your internet provider, can read it and change it.

**HTTPS** is the same HTTP sent inside an encrypted connection (TLS). It adds three things: nobody on the path can read it, nobody can change it unnoticed, and a **certificate** proves the server really is `shop.example.com`. In this lesson the browser is **Chrome** on a café's Wi-Fi, the server is **NGINX** at `203.0.113.10`, and the certificate comes from **Let's Encrypt**.

## How it works

- **Request and response:** each starts with one line (`POST /login HTTP/1.1`, or `HTTP/1.1 200 OK`), then headers, then an empty line, then an optional body.
- **Headers that matter:** `Host` names the site. `Content-Type` and `Content-Length` describe the body. `Set-Cookie` and `Cookie` carry your session. `Cache-Control` says who may keep a copy. `Location` says where a redirect points.
- **Plain HTTP:** port 80, sent as text. Anyone on the path can read a password, copy a session cookie, or alter the page.
- **TLS handshake:** before any request, browser and server swap hellos and agree on a secret key. With TLS 1.3 this costs one extra round trip for each new connection.
- **Certificate:** the server's proof of identity. It says "this key belongs to `shop.example.com`", carries a start and an end date, and is signed by a certificate authority the browser already trusts. Past the end date, browsers refuse it.
- **Keep-alive:** the handshake is paid once per connection, so browsers keep a connection open and send many requests down it.
- **Redirect and HSTS:** a server answers plain HTTP with `301` and `Location: https://…`. The `Strict-Transport-Security` header (HSTS) then tells the browser to use HTTPS by itself next time, so that plain first request is not sent again.

## Real world

Almost all of the web is HTTPS today: HTTP Archive's 2024 Web Almanac found 98% of requests on mobile sent over HTTPS, and 95.6% of mobile home pages. Certificates once cost money and were installed by hand. Free, automated certificate authorities such as Let's Encrypt changed that, and browsers now label plain HTTP pages "Not secure".

HTTP itself has moved on too. **HTTP/1.1** sends one request at a time on each connection. **HTTP/2** sends many requests at once down a single connection. **HTTP/3** does the same over QUIC, a newer transport that runs on UDP and has TLS 1.3 built in, so connecting and encrypting take one round trip together. Methods, headers and status codes are the same in all three.

## Try it

1. Press play and watch one visit start. A blue **TLS handshake** goes out through the **CAFE WI-FI ROUTER** and comes back, then green **HTTPS: encrypted** requests follow on the same connection. **Wi-Fi can read** says only the site's name, and **Average wait** stays near 60 ms.
2. Turn off **HTTPS**. Every packet turns yellow, **TLS handshakes / s** drops to 0 and **Wi-Fi can read** changes to every word. Click the **CAFE WI-FI ROUTER** and read its live log: each path and the session cookie are there in plain text. **Average wait** barely moves, because with reused connections encryption costs very little.
3. Turn **HTTPS** back on, then turn off **Reuse connections (keep-alive)**. Now a blue handshake goes out and back before every single request. **TLS handshakes / s** climbs to match **Answered / s**, and **Average wait** rises from about 60 ms to 130 ms.
4. Turn keep-alive back on and wait a few seconds, then turn on **Certificate has expired**. Requests on connections that are already open still get answers. If keep-alive was turned on only a moment before, no connection is open yet, so the failures start at once. Every new handshake reaches the **WEB SERVER**, the certificate comes back, and it flashes red at the browser. Within twenty seconds **Answered / s** falls to 0 and **Failed / s** climbs, although the server is healthy.
5. Turn the expired certificate off, click the **WEB SERVER** and press **Simulate failure**. This time packets flash red at the server itself: nothing answers at all. Soon **Answered / s** reads 0 and **Failed / s** about 3. Press **Bring back online** when you have seen it.

## Sources

- [RFC 9112, HTTP/1.1](https://www.rfc-editor.org/rfc/rfc9112.html): start line, header lines, empty line, optional body; Content-Length
- [RFC 8446, TLS 1.3 (August 2018)](https://www.rfc-editor.org/rfc/rfc8446): the full handshake of section 2, which section 2.3 calls the 1-RTT handshake
- [HTTP Archive, Web Almanac 2024: Security](https://almanac.httparchive.org/en/2024/security): 98% of requests on mobile over TLS; 95.6% of mobile home pages over HTTPS
- [Let's Encrypt: How It Works](https://letsencrypt.org/how-it-works/), [Challenge Types](https://letsencrypt.org/docs/challenge-types/), [Getting Started](https://letsencrypt.org/getting-started/), [Integration Guide](https://letsencrypt.org/docs/integration-guide/) and [Chains of Trust](https://letsencrypt.org/certificates/): ACME with an account key pair; HTTP-01 file at /.well-known/acme-challenge/ holding the token and a key thumbprint; validation from multiple network perspectives; CSR signed by the private key; CT logs; Certbot recommended for most people; renew with a third of the lifetime left; chains up to ISRG Root X1
- [Let's Encrypt, 2025 annual letter (29 December 2025)](https://letsencrypt.org/2025/12/29/eoy-letter-2025) and [From 90 to 45 (2 December 2025)](https://letsencrypt.org/2025/12/02/from-90-to-45): 762 million websites and ten million certificates on some days; 90-day certificates, 64 days from 10 February 2027 and 45 days from 16 February 2028
- [Chromium, client_socket_pool_manager.cc](https://github.com/chromium/chromium/blob/main/net/socket/client_socket_pool_manager.cc) and [NGINX, keepalive_timeout](https://nginx.org/en/docs/http/ngx_http_core_module.html#keepalive_timeout): up to 6 connections per host; keepalive_timeout 75 s by default
