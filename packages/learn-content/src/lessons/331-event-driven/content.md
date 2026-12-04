## Overview

Event-driven architecture lets a service announce that something happened, such as an order being placed, and lets any number of other services react on their own schedule without the publisher knowing who they are. The hard parts are delivering each event to every interested service exactly as often as it needs, letting each one fall behind or fail without hurting the others, and adding a new reader later that can catch up on history. NATS JetStream, the persistence layer of the open-source NATS messaging system, does this with streams and consumers: the stream stores each event once, and every consumer keeps its own position in it.

## How it works

- **An event is stored once in a stream:** The orders service publishes orders.placed to the ORDERS stream, which stores it once, on disk, at the next sequence number, and answers with a PubAck naming that sequence. A Nats-Msg-Id header lets the stream drop a retried publish inside its duplicate window (2 minutes by default) instead of storing the order twice. 12 events take 12 messages however many services read them.
- **Each consumer keeps its own position:** Billing, shipping and the search indexer are separate durable consumers on the same stream. Each tracks what it has been delivered and its ack floor, so 12 events to 3 consumers make 12 x 3 = 36 deliveries, and a slow or broken consumer falls behind alone while the others carry on.
- **Ack, or it comes back:** With AckExplicit, the client default for pull consumers, each message must be acked. One that is not acked within AckWait, 30 seconds by default, is delivered again; a Nak asks for redelivery at once. MaxDeliver caps the attempts, after which the message stays in the stream and the server publishes a max-deliveries advisory you can route to an alert or a dead-letter handler.
- **Replay from any sequence:** Because the stream keeps events until its limits, here 7 days, a new consumer can start anywhere: DeliverPolicy all from the first retained message, by_start_sequence or by_start_time from a chosen point, or new for only what arrives next. Adding analytics later replays the history it missed without the orders service doing anything.

## Try it

1. Press play at the defaults: 12 events published, 3 consumers. Each event is stored once and pulled by billing, shipping and the search indexer, which each ack it. One retried publish is answered as a duplicate. **Deliveries** reads 36 and **Published** reads 12.
2. Set **Consumers** to 4 and keep **Events published** at 12. Analytics joins and pulls the same events. **Deliveries** rises to 48 while **Published** stays at 12.
3. Set **Events published** to 20 and keep **Consumers** at 4. **Published** reads 20 and **Deliveries** reads 80.

## Sources

- [Your first stream | NATS Documentation](https://docs.nats.io/nats-concepts/jetstream/streams): limits retention, file storage and Old discard by default; the 2-minute duplicate window for Nats-Msg-Id
- [Publishing | NATS Documentation](https://docs.nats.io/learn/jetstream/publishing): PubAck fields stream, sequence and duplicate; a repeated Nats-Msg-Id returns the original sequence
- [Ack responses and redelivery | NATS Documentation](https://docs.nats.io/learn/jetstream/acknowledgment): AckWait 30 s by default, Nak redelivers at once, BackOff, MaxDeliver -1 by default, messages past MaxDeliver stay in the stream, the MAX_DELIVERIES advisory
- [Stream and consumer policies | NATS Documentation](https://docs.nats.io/learn/jetstream/policies): DeliverPolicy all (default), last, new, by_start_sequence, by_start_time, last_per_subject
- [Pull consumers in depth | NATS Documentation](https://docs.nats.io/nats-concepts/jetstream/consumers): MaxAckPending defaults to 1000
- [Create Stream | NATS Documentation](https://docs.nats.io/reference/jetstream/api/stream/create): retention limits by default, num_replicas at most 5
- [nats-server source: server/consumer.go](https://raw.githubusercontent.com/nats-io/nats-server/main/server/consumer.go): JsAckWaitDefault 30 s, JsDefaultMaxAckPending 1000, MaxDeliver -1, the max-deliveries advisory subject
- [nats.go source: jetstream/consumer_config.go](https://raw.githubusercontent.com/nats-io/nats.go/main/jetstream/consumer_config.go): AckPolicy defaults to AckExplicitPolicy and DeliverPolicy to DeliverAllPolicy in the Go client
- [natscli source: cli/consumer_command.go](https://raw.githubusercontent.com/nats-io/natscli/main/cli/consumer_command.go): consumer add flags, explicit ack as the pull default, the consumer info fields
- [NATS | CNCF](https://www.cncf.io/projects/nats/): NATS is a CNCF project
