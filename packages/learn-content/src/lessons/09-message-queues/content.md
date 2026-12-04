## Overview

A **message queue** is a waiting line for work. Instead of doing slow tasks (charging a card, sending an email) while the customer waits, the web server drops a small "job" in the queue and replies right away. Separate workers pick jobs off the queue in the background.

A publisher confirm tells the API that the broker accepted its routed job. The API can now reply **202 Accepted**. A separate consumer acknowledgement tells the broker that the worker finished. This example uses a durable queue, persistent messages and manual acknowledgements. A real queue also has storage and retention limits.

## How it works

- **Producer and consumer:** the producer (web server) adds messages; consumers (workers) take them off and process them. Neither needs to know about the other.
- **Async decoupling:** the user gets an answer as soon as the job is safely queued.
- **Buffering spikes and backpressure:** the queue soaks up bursts and lets workers catch up later. If the backlog keeps growing, that is your signal to add workers or slow the producers down (backpressure).
- **At-least-once delivery and idempotency:** a worker only acknowledges a message after it finishes. If it crashes first, the message is delivered again, so jobs must be safe to run twice (for example, reuse an order-specific idempotency key at the payment provider). Several workers on one queue finish jobs out of order, and a redelivered job jumps back in line. Kafka keeps order only within a partition. Retry passing failures after a growing delay, not at once.
- **Dead-letter queue:** a message that keeps failing is moved to a separate dead-letter queue after a few retries, so one bad job cannot block the line forever.
- **Scaling consumers, and queue vs pub/sub:** you add throughput by adding workers that share one queue, where each message goes to one worker. In pub/sub, every subscriber gets its own copy of each message instead.

## Real world

Amazon SQS and RabbitMQ are classic work queues: a web app enqueues jobs and a pool of workers drains them. Apache Kafka is a durable, replayable log used for event streams, where several consumer groups each read the same events. Libraries like Celery (Python) and Sidekiq (Ruby) run background jobs the same way.

With 60 jobs waiting and 4 new jobs/s, two workers doing 2 jobs/s each can only keep up. A third worker leaves 2 jobs/s for the backlog, so the line clears in 30 seconds if those rates hold. In a real incident, also check the oldest waiting job, the count in flight and downstream headroom before increasing concurrency.

## Try it

1. Start with the defaults and watch yellow **Job** packets flow into the **QUEUE**. **Incoming vs capacity** reads 2 / 1.3 per s, so the tray fills and **Jobs waiting in queue** keeps climbing. This model gives queued jobs unlimited waiting space.
2. Raise **Workers** to 3 and drop **Time per job** to 1s. Capacity is now 3 per s, the green **Job done** pulses speed up, and the backlog drains to 0.
3. Turn **Use a queue** off and push **Incoming orders** to 6/s. With no line to wait in, any order that arrives while every worker is busy turns red and **Jobs lost** starts counting up.
4. Turn **Use a queue** back on. The same spike now just piles up in the tray instead of being lost.
5. Click **WORKER 1** and press **Simulate failure**. The remaining workers keep pulling jobs and the backlog grows, while newly accepted jobs wait for available workers. Press **Bring back online** (or **Reset** in the toolbar) to recover.

## Sources

- [RabbitMQ publisher confirms and consumer acknowledgements](https://www.rabbitmq.com/docs/confirms)

## Sources

- [LinkedIn, Introducing Northguard and Xinfra (25 June 2025)](https://www.linkedin.com/blog/engineering/infrastructure/introducing-northguard-and-xinfra): over 32 trillion records and 17 PB a day on 400,000 topics, 10,000+ machines in 150 clusters; uses from logging to database replication; reprocessing after fixes; topics moving to Northguard
- [LinkedIn, Running Kafka At Scale (20 March 2015)](https://engineering.linkedin.com/kafka/running-kafka-scale): tracking events; TrackerProducer; a distributed commit log kept for days; Samza and Hadoop consumers; the Kafka Console Auditor
- [Apache Kafka, Introduction](https://kafka.apache.org/intro) and [Design](https://kafka.apache.org/42/design/design/): producers never wait for consumers; order within a partition; consumers pull and catch up; a position is one offset, and consumers can rewind to re-consume
- [RabbitMQ docs: Confirms](https://www.rabbitmq.com/docs/confirms), [Queue Length Limit](https://www.rabbitmq.com/docs/maxlength) and [Quorum Queues](https://www.rabbitmq.com/docs/quorum-queues): publisher confirms and consumer acknowledgements are independent; prefetch caps unacknowledged deliveries; unacked messages are requeued when a channel closes; drop-head by default, reject-publish answers with basic.nack; Raft-based quorum queues confirm after replication; delivery limit 20 by default from 4.0; dead-lettering at most once by default
