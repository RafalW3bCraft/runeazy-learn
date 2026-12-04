## Overview

gRPC is a remote procedure call framework: a service and its methods are written in a `.proto` file, and code generated from it gives the client a stub that looks like a local function. Each call is an HTTP/2 stream carrying Protocol Buffers messages and ending with a status code. Here the checkout service calls the inventory service’s `CheckStock` through Envoy, with a deadline; whether checkout gets any answer depends on that deadline and on whether the method streams.

## How it works

- **The contract in a proto file:** `service InventoryService { rpc CheckStock(CheckStockRequest) returns (CheckStockResponse); }` defines the method, its request and its response. `protoc` generates client stubs and server interfaces for each language. On the wire a call is an HTTP/2 `POST /inventory.v1.InventoryService/CheckStock` with `content-type: application/grpc`; each message is a 5-byte prefix (a compressed flag and a 4-byte length) and the Protobuf bytes. The request for four item ids is 11 bytes.
- **Deadlines:** gRPC sets no deadline by default, so a call to a stuck server can wait for ever. The client sets one (`context.WithTimeout(ctx, 250*time.Millisecond)` in Go); it travels as the `grpc-timeout` header, and the server’s context is cancelled when it passes. Four lookups of 80 ms need 320 ms: with a 250 ms deadline the call ends with `DEADLINE_EXCEEDED` and the fourth query is cancelled.
- **Unary or streaming:** A unary method returns one response, so a call that runs out of time returns nothing: 0 items. A server-streaming method (`returns (stream StockLevel)`) sends each result as soon as it is ready, so the client already holds 3 items when the same deadline passes. The status is still `DEADLINE_EXCEEDED`: the client must decide what partial results mean.
- **Status codes and retries:** Every call ends with a `grpc-status` in the trailers: 0 `OK`, 1 `CANCELLED`, 3 `INVALID_ARGUMENT`, 4 `DEADLINE_EXCEEDED`, 14 `UNAVAILABLE` and others. Retry `UNAVAILABLE` with backoff, never `INVALID_ARGUMENT`, and `DEADLINE_EXCEEDED` only for idempotent calls and within the caller’s own deadline. gRPC can retry automatically from a service config listing `retryableStatusCodes`.

## Try it

1. Press play at the defaults: 4 items, 80 ms each, a 250 ms deadline, unary. Three lookups come back from the database, the fourth is canceled, and checkout cancels the call. **Delivered items** reads 0 and **Status** DEADLINE_EXCEEDED.
2. Turn on **Server streaming**. Each finished item now travels back to checkout on its own. **Delivered items** reads 3, but **Status** is still DEADLINE_EXCEEDED.
3. Turn **Server streaming** off and set **Client deadline** to 400 ms. All four lookups finish and one response with status OK reaches checkout. **Delivered items** reads 4.

## Sources

- [gRPC: core concepts, architecture and lifecycle](https://grpc.io/docs/what-is-grpc/core-concepts/)
- [gRPC: deadlines](https://grpc.io/docs/guides/deadlines/)
- [gRPC: status codes](https://grpc.io/docs/guides/status-codes/)
- [gRPC over HTTP/2 protocol](https://github.com/grpc/grpc/blob/master/doc/PROTOCOL-HTTP2.md)
- [gRPC Motivation and Design Principles (2015-09-08)](https://grpc.io/blog/principles/): gRPC as the rework of Google's internal Stubby RPC system
- [gRPC FAQ](https://grpc.io/docs/what-is-grpc/faq/): gRPC is a CNCF project
- [gRPC status codes (statuscodes.md)](https://github.com/grpc/grpc/blob/master/doc/statuscodes.md): code numbers and when the library produces them
- [gRPC: retry](https://grpc.io/docs/guides/retry/): retryPolicy with retryableStatusCodes in the service config
