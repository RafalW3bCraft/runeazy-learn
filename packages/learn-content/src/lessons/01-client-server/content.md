## Overview

Almost everything on the web is a conversation between two programs. The **client** (your browser, a phone app, a script) starts it by sending a **request**. The **server** waits for requests and sends back a **response**.

In ordinary HTTP the server only answers: one request, one response. HTTP itself does not link one request to the next, so anything the server remembers about you (a login, a cart) it keeps on purpose, and finds again through something the browser sends, usually a cookie.

In this lesson the client is **Chrome** and the server is **NGINX**, a widely used web server, at the address `203.0.113.10`.

## How it works

- **Address and port:** a server is found at an IP address and listens on a port: 443 for secure web traffic (HTTPS), 80 for plain HTTP.
- **Connection:** before asking anything, the client opens a connection and the two agree on encryption (TLS). HTTP/1.1 and HTTP/2 run over TCP; HTTP/3 runs over QUIC, which carries TLS inside it.
- **Request:** a method (`GET` to read, `POST` to send), a path (`/products`) and headers such as `Host`.
- **Response:** a status code, headers, and a body: the page, an image or some data.
- **Status codes:** the first digit tells the story. `2xx` it worked, `3xx` look somewhere else, `4xx` the request is wrong, `5xx` the server failed. No response at all means the server is down or unreachable.
- **Stateless:** HTTP is a stateless protocol: each request must make sense on its own. The application behind the server can still keep state, such as sessions and carts, in memory or a database. A **cookie** that the browser sends every time tells it which session a request belongs to.
- **Limits:** one server handles many clients at once, but only so many. Past that, requests wait in line, and then they are turned away.

## Real world

The same model runs far beyond web pages. A phone app fetching your messages, a smart TV loading a film, one company's server calling another company's API: each is a client sending requests to a server.

Not every exchange is one request and one answer. Once a client opens a WebSocket or a server-sent event stream, the server can send messages down it whenever it has news: a chat message, a price change. The client still opened that channel.

NGINX and Apache are the classic web servers. One machine can hold many thousands of open connections, within limits set in its configuration and by the operating system, which is why a small site runs happily on one server. Large sites outgrow that, and put many servers behind a load balancer.

## Try it

1. Press play and watch a few visits. Yellow **Request** packets travel from the three clients to the **WEB SERVER**, and a green **Response** goes back to whoever asked. In this plain request/response traffic the server only ever answers.
2. Drag **Visitors** to 12 per second. **Busy now** fills up, **Waiting in line** grows and **Answer time** climbs: one server can only do so much at once.
3. Now drag **Time to build one page** to 1000 ms. The line fills up, red **Turned away** packets go back to the clients and **Turned away / s** climbs.
4. Drag **Requests handled at once** to 8. **Answered / s** rises and fewer clients are turned away than with 4 at once, but some still are: a bigger server buys room, and this crowd is still too big for it.
5. Click the **WEB SERVER** and press **Simulate failure**. Every request flashes red at the server: with one server, when it is down the whole site is down. Press **Bring back online** when you have seen it.

## Sources

- [RFC 9110: HTTP Semantics, 3.3 Connections, Clients and Servers (stateless) and 3.4 Messages](https://www.rfc-editor.org/rfc/rfc9110.html#section-3.3)
- [MDN: An overview of HTTP, "HTTP is stateless, but not sessionless"](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Overview)
- [RFC 9114: HTTP/3, 1 Introduction (HTTP over QUIC)](https://www.rfc-editor.org/rfc/rfc9114.html#section-1)
- [RFC 6455: The WebSocket Protocol, 1.2 Protocol Overview](https://www.rfc-editor.org/rfc/rfc6455.html#section-1.2)
- [HTML Standard: Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
