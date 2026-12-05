## Overview

Pub/Sub sends messages to connected subscribers, while a stored list can keep work until a consumer removes it. These are different delivery contracts. Choosing a command that looks like messaging does not establish persistence, acknowledgment or exactly-once processing.

## How it works

- **Delivery and retained work:** An offline Pub/Sub subscriber does not receive a later replay of messages it missed. RPUSH and a corresponding pop can retain a list entry for later consumption, but the entry can be lost to the application after it is popped and before processing finishes. Streams and other queue designs add explicit delivery state for different needs.
- **Worked example:** The example publishes one message while its subscriber is offline, so Pub/Sub delivers none to it later. A list queue retains the entry until it is popped. An online Pub/Sub subscriber receives the message immediately; neither case alone implements acknowledged redelivery.
- **Operational decisions:** Choose immediate notifications for events that may be missed and a retained work protocol for jobs that must survive disconnects. Bound queues and subscriber output buffers, handle reconnects, and make side effects repeatable. Separate transport delivery from a durable record of completed business work.
- **Model boundaries:** The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Inspect the operation

This is a small illustrative operation trace, rather than a production configuration.

```text
SUBSCRIBE updates
# Another connection:
PUBLISH updates changed
RPUSH jobs resize:42
BLPOP jobs 5
```

## Try it

1. Press play at the defaults. With Use a stored list queue = Off, Subscriber online at publish = Off, the Messages received later reading is 0.
2. Keep the message in a list queue until a later pop. With Use a stored list queue = On, Subscriber online at publish = Off, the Messages received later reading is 1.
3. Use Pub/Sub with an online subscriber. With Use a stored list queue = Off, Subscriber online at publish = On, the Messages received later reading is 1.

## Model limits

The stage runs a bounded teaching example without allocating infrastructure. Its result follows only the stated inputs and assumptions. Real deployments require provider-specific configuration, observed workload evidence and validation of the failure and recovery paths described in the primary reference.

## Sources

- [Valkey docs: Pub/Sub](https://valkey.io/topics/pubsub/)
