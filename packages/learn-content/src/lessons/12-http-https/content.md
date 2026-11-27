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

Almost all of the web is HTTPS today: Google reports that well over 90% of the pages Chrome loads use it. Certificates once cost money and were installed by hand. Free, automated certificate authorities such as Let's Encrypt changed that, and browsers now label plain HTTP pages "Not secure".

HTTP itself has moved on too. **HTTP/1.1** sends one request at a time on each connection. **HTTP/2** sends many requests at once down a single connection. **HTTP/3** does the same over QUIC, a newer transport that runs on UDP and has TLS 1.3 built in, so connecting and encrypting take one round trip together. Methods, headers and status codes are the same in all three.

## Try it

1. Press play and watch one visit start. A blue **TLS handshake** goes out through the **CAFE WI-FI ROUTER** and comes back, then green **HTTPS: encrypted** requests follow on the same connection. **Wi-Fi can read** says only the site's name, and **Average wait** stays near 60 ms.
2. Turn off **HTTPS**. Every packet turns yellow, **TLS handshakes / s** drops to 0 and **Wi-Fi can read** changes to every word. Click the **CAFE WI-FI ROUTER** and read its live log: each path and the session cookie are there in plain text. **Average wait** barely moves, because with reused connections encryption costs very little.
3. Turn **HTTPS** back on, then turn off **Reuse connections (keep-alive)**. Now a blue handshake goes out and back before every single request. **TLS handshakes / s** climbs to match **Answered / s**, and **Average wait** rises from about 60 ms to 130 ms.
4. Turn keep-alive back on and wait a few seconds, then turn on **Certificate has expired**. Requests on connections that are already open still get answers. If keep-alive was turned on only a moment before, no connection is open yet, so the failures start at once. Every new handshake reaches the **WEB SERVER**, the certificate comes back, and it flashes red at the browser. Within twenty seconds **Answered / s** falls to 0 and **Failed / s** climbs, although the server is healthy.
5. Turn the expired certificate off, click the **WEB SERVER** and press **Simulate failure**. This time packets flash red at the server itself: nothing answers at all. Soon **Answered / s** reads 0 and **Failed / s** about 3. Press **Bring back online** when you have seen it.
