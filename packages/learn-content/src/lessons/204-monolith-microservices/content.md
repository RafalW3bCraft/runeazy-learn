## Overview

A monolith deploys its whole application as one unit; microservices split it into separately deployed services that talk over the network. The same business logic can live either way, and the choice changes latency, failure modes, deploys and who owns what. Here a Go shop places an order: checkout does 2 ms of its own work and needs a price quote and a stock reservation, 2 ms each, either as function calls in one process or as gRPC calls to separate pricing and inventory services.

## How it works

- **A function call or a network call:** inside one process `pricing.Quote(cart)` costs almost nothing beyond its 2 ms of work and cannot be lost on the way. As a gRPC call the cart is encoded as protobuf, sent over HTTP/2, often through sidecar proxies, decoded and answered, here 5 ms of extra cost per call. The call can also time out or fail halfway, and the two sides now deploy separately, so the API contract has to stay compatible.
- **Calls add up on the critical path:** the shopper waits for everything checkout waits for. The monolith places the order in 6 ms. Split into services and called one after the other, it takes 16 ms. The two calls do not depend on each other, so calling them at once with `errgroup` brings it to 9 ms. With 20 ms per hop, a busy mesh or a cross-zone call, the sequential version takes 46 ms.
- **Every remote call is a new way to fail:** if checkout needs three services that are each up 99.9% of the month, it is up about 99.7% of the month: roughly 129 minutes of failures instead of 43. Every call needs a deadline, retries need idempotent operations, and a failing dependency needs a circuit breaker or a degraded path.
- **Split for teams and scaling, not for tidiness:** separate services pay off when teams must deploy independently, when parts have very different scaling or isolation needs, or when one failure must not take down the rest. Without those reasons a modular monolith, one deployable with enforced internal boundaries, keeps the clean structure without the network. Shopify has run its core commerce platform this way for years and enforces the boundaries with its open-source tool Packwerk.

## Try it

1. Press play at the defaults: one process, pricing and inventory called as functions. The order goes to checkout and straight back; pricing and inventory run as modules inside it. **Checkout latency** reads 6 ms.
2. Turn on **Split into services**. Checkout calls pricing, waits for the quote, then calls inventory. **Checkout latency** reads 16 ms, with 10 ms of **Network wait**.
3. Turn on **Call both at once**. Both gRPC calls leave together and checkout waits for the slower. **Checkout latency** reads 9 ms.
4. Turn off **Call both at once** and set **Network cost per call** to 20 ms. The same 6 ms of work now takes 46 ms, 40 of them on the network. **Checkout latency** reads 46 ms.

## Sources

- [Deconstructing the Monolith: Designing Software that Maximizes Developer Productivity (Shopify Engineering, 21 February 2019)](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity): one of the largest Rails codebases; fragile code and simple changes needing a lot of context; microservices' costs (pipelines, per-service overhead, network latency and reliability); a modular monolith with components by domain and public APIs
- [Under Deconstruction: The State of Shopify's Monolith (Shopify Engineering, 16 September 2020)](https://shopify.engineering/shopify-monolith): each component owned by a team; Packwerk analyses static constant references in pull requests; storefront rendering and card vaulting run as separate services
- [Packwerk (GitHub)](https://github.com/Shopify/packwerk), [its USAGE.md](https://github.com/Shopify/packwerk/blob/main/USAGE.md) and [v3.0.0 release notes (1 March 2023)](https://github.com/Shopify/packwerk/releases/tag/v3.0.0): repository and gem 1.0.0 published 23 September 2020; `bin/packwerk check` reports dependency violations and prints "No offenses detected"; privacy checking removed from core in 3.0.0 and kept in packwerk-extensions
- [Deadlines (gRPC)](https://grpc.io/docs/guides/deadlines/) and [gRPC over HTTP2](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md): no deadline by default; DEADLINE_EXCEEDED on the client; the server sees the deadline and should stop work; `grpc-timeout` header; messages in HTTP/2 DATA frames
- [Language Guide (proto 3) (Protocol Buffers)](https://protobuf.dev/programming-guides/proto3/): field numbers identify fields on the wire, cannot change once in use and should never be reused; old binaries ignore new fields
- [errgroup (golang.org/x/sync)](https://pkg.go.dev/golang.org/x/sync/errgroup): goroutines for subtasks of a common task; `Wait` returns the first error; `WithContext` cancels on the first error
