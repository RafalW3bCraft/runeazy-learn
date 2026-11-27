## Overview

Almost everything on the web is a conversation between two programs. The **client** (your browser, a phone app, a script) starts it by sending a **request**. The **server** waits for requests and sends back a **response**.

The server never speaks first, and it does not remember you between requests. Each exchange stands alone: one request, one response.

In this lesson the client is **Chrome** and the server is **NGINX**, a widely used web server, at the address `203.0.113.10`.

## How it works

- **Address and port:** a server is found at an IP address and listens on a port: 443 for secure web traffic (HTTPS), 80 for plain HTTP.
- **Connection:** before asking anything, the client opens a connection (TCP) and the two agree on encryption (TLS).
- **Request:** a method (`GET` to read, `POST` to send), a path (`/products`) and headers such as `Host`.
- **Response:** a status code, headers, and a body: the page, an image or some data.
- **Status codes:** the first digit tells the story. `2xx` it worked, `3xx` look somewhere else, `4xx` the request is wrong, `5xx` the server failed. No response at all means the server is down or unreachable.
- **Stateless:** the server keeps nothing between requests. A **cookie** that the browser sends every time lets the shop recognise you.
- **Limits:** one server handles many clients at once, but only so many. Past that, requests wait in line, and then they are turned away.

## Real world

The same model runs far beyond web pages. A phone app fetching your messages, a smart TV loading a film, one company's server calling another company's API: each is a client sending requests to a server.

NGINX and Apache are the classic web servers. A single modern machine can hold tens of thousands of connections, which is why a small site runs happily on one server. Large sites outgrow that, and put many servers behind a load balancer.

## Try it

1. Press play and watch a few visits. Yellow **Request** packets travel from the three clients to the **WEB SERVER**, and a green **Response** goes back to whoever asked. The server never sends anything first.
2. Drag **Visitors** to 12 per second. **Busy now** fills up, **Waiting in line** grows and **Answer time** climbs: one server can only do so much at once.
3. Now drag **Time to build one page** to 1000 ms. The line fills up, red **Turned away** packets go back to the clients and **Turned away / s** climbs.
4. Drag **Requests handled at once** to 8. **Answered / s** rises and fewer clients are turned away than with 4 at once, but some still are: a bigger server buys room, and this crowd is still too big for it.
5. Click the **WEB SERVER** and press **Simulate failure**. Every request flashes red at the server: with one server, when it is down the whole site is down. Press **Bring back online** when you have seen it.
