## Overview

The shop's phone app holds no products and no orders of its own. It asks the shop's server for them. An **API** (application programming interface) is the agreed way to ask: which addresses exist, what a request must look like, and what the answer will look like. One program asks, another answers, and no person reads the messages in between.

The phone app, the website in a browser and a partner's script all use the same API. Most web APIs follow a style called **REST**: every thing (a product, an order) has its own address, the HTTP method says what to do with it, and the data travels as **JSON**, a simple text format.

In this lesson the API is a **Node.js** program at `https://shop.example.com/v1`, with its data in **PostgreSQL**. Requests, responses and headers are covered in HTTP and HTTPS. Here you learn how an API uses them.

## How it works

- **Resources:** every thing the API offers has an address. `/v1/orders` is the collection of orders, and `/v1/orders/5001` is one order.
- **Methods:** the HTTP method says what to do with a resource. `GET` reads it, `POST` creates a new one, `PUT` replaces it, `PATCH` changes part of it, `DELETE` removes it. `GET`, `PUT` and `DELETE` are idempotent, so a client may resend them after a timeout. A `POST` is not, so APIs that create orders or payments accept an `Idempotency-Key` header and return the first result for a repeat.
- **JSON:** request and response bodies are JSON: names and values in plain text, such as `{"id": 5001, "status": "shipped"}`. Every programming language can read and write it.
- **Status codes:** the code says what happened: `200` OK, `201` created (a `Location` header gives the new address), `204` done with nothing to send back, `400` malformed request, `401` no valid login, `403` logged in but not allowed, `404` no such resource, `429` too many calls, `409` or `422` well formed but impossible to carry out, `500` the server broke. With 4xx the caller must fix the request, and with 5xx the API's own team must fix the server.
- **Stateless:** the API remembers nothing between calls. Every call carries all it needs, including who is asking: an `Authorization` header with a token the client received at login.
- **Pages:** a list comes back a page at a time: `?limit=20`, then the next page after the last item you saw (a **cursor**). One answer holding everything gets slower and heavier as the data grows.
- **Changing an API:** programs you cannot update depend on it, so add fields and addresses freely, and never rename or remove one. A change that must break goes into a new version, `/v2/`, while `/v1/` keeps working.

## Real world

Almost every app you use is a screen on top of an API. Companies also offer APIs to other companies: payments, maps, weather, messaging. A public API comes with documentation that lists every address, field and status code, because the people calling it cannot read its code.

REST is the most common style, not the only one. GraphQL lets the caller say exactly which fields it wants, and gRPC is popular between a company's own services. A public API also limits how many calls each caller may make, and often sits behind a gateway: see the topics Rate limiting and API gateway.

## Try it

1. Press play and watch a few calls. Yellow **Read (GET)** and pink **Write (POST)** calls leave the four clients for the **API SERVER**, which asks the **DATABASE** and sends back a green **2xx: it worked**. One call in ten has a mistake in it: the API refuses it with an orange **4xx: request refused** and never asks the database. **Worked (2xx) / s** settles near 4.5 and **Refused (4xx) / s** near 0.5.
2. Drag **Calls with a mistake** to 50%. Half of the calls now turn back orange at the API. **Refused (4xx) / s** climbs to about 2.5 and **Worked (2xx) / s** falls to about 2.5, while **Server failed (5xx) / s** stays at 0: the server is healthy, and only the callers can fix this. Drag it back to 10%.
3. Click the **DATABASE** and press **Simulate failure**. Good calls now flash red at the database and come back as a red **5xx: server failed**. **Server failed (5xx) / s** climbs to about 4.5 and **Worked (2xx) / s** drops to 0. Calls with a mistake are still refused with a 4xx, because the API checks a call before it asks the database. Press **Bring back online** when you have seen it.
4. Drag **Page size of list calls** to 2000. **One page of orders** goes from `20 orders · 6 kB · 15 ms` to `2000 orders · 600 kB · 312 ms`, and the green answers to list calls crawl back to the clients. A bigger page means fewer calls to read everything, but each answer is slower and heavier. That is why real APIs cap the page size.
5. Turn off **Keep /v1 running**. In this simulation the **OLD PHONE APP** still calls `/v1`, and the other clients call `/v2`. Every call the old app makes now comes back orange with a `404`, **Old phone app** reads `broken: 404 on every call`, and **Refused (4xx) / s** rises to about 1.6. Nobody touched the old app: the API changed under it. Turn the switch back on.

## Sources

- [Stripe API reference](https://docs.stripe.com/api), [Authentication](https://docs.stripe.com/api/authentication), [Errors](https://docs.stripe.com/api/errors) and [Pagination](https://docs.stripe.com/api/pagination): organised around REST; form-encoded requests, JSON responses; requests without authentication or over plain HTTP fail; sk_test_ keys; 200 the only 2xx code listed; 4xx for requests that failed given the information provided, 5xx for rare server errors; limit 10 by default, 1 to 100; starting_after and ending_before; reverse chronological order
- [Stripe, API versioning](https://docs.stripe.com/api-versions) and [Upgrades](https://docs.stripe.com/upgrades): monthly releases without breaking changes since 2024-09-30.acacia; twice-yearly major releases; Stripe-Version header; default version set by the first request; backward-compatible changes; current version 2026-11-18.endive on 4 December 2026
- [Stripe blog, APIs as infrastructure: future-proofing Stripe with versioning (5 August 2017)](https://stripe.com/blog/api-versioning): version change modules; almost a hundred backwards-incompatible upgrades over six years
- [Express source, response.js and application.js](https://github.com/expressjs/express/tree/master/lib) and [body-parser, lib/utils.js](https://github.com/expressjs/body-parser/blob/master/lib/utils.js): weak ETags by default, 304 for fresh requests; 100kb body limit by default
