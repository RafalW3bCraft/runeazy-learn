## Overview

A delayed message is accepted now and handed to consumers later: a reminder in 15 minutes, a retry in 30 seconds, an unpaid order cancelled at its deadline. The broker's job is to keep the message safe while it waits and not let anyone see it early; the delivery time is the earliest a consumer can have it, not a promise that one will. RabbitMQ quorum queues do this natively since RabbitMQ 4.4. Here the checkout service publishes an order.expire message for every new order, due in 15 minutes, and expiry workers cancel the orders that are still unpaid.

## How it works

- **Publish now, available later:** The publisher sets the x-opt-delivery-time header to a future Unix time in milliseconds. The quorum queue routes and replicates the message at once and confirms it to the publisher, but makes it available to consumers only at that time. No plugin or queue argument is needed, and delayed messages count toward the queue's length limits. Before quorum queues could do this, the usual tool was the delayed message exchange plugin, which kept delayed messages on a single node; Team RabbitMQ no longer maintains it.
- **Due is not delivered:** At its delivery time a message becomes available, and then it waits for a consumer like any other. 12 orders placed in the same second fall due in the same second; 4 workers with prefetch 1 and 2 s of work each take them in 3 waves, so the last order is cancelled 4 s after its deadline. A deadline that matters to the second needs enough consumers for the busiest second, or a check in the handler that does not depend on when the message arrived.
- **Delayed retry after a failure:** If a worker rejects a message, for example because the order row is locked by a payment in progress, RabbitMQ increments its delivery-count. With delayed retry (RabbitMQ 4.3) set to failed, the message is held for min(min_delay x delivery-count, max_delay) before it is redelivered: 1 s, 2 s, 3 s and so on up to 30 s with a 1000 ms minimum and a 30000 ms maximum. Without it a rejected message comes straight back and a broken handler spins.
- **A delivery limit, then dead letters:** Quorum queues have a delivery limit of 20 by default since RabbitMQ 4.0. A message whose deliveries exceed it is dropped, or dead-lettered if the queue has a dead letter exchange. For dead letters that must not be lost, set dead-letter-strategy to at-least-once with overflow reject-publish.

## Try it

1. Press play at the defaults: 12 orders due at once, 4 expiry workers. Checkout publishes each order.expire and gets a confirm at once; when they fall due, the workers take them 4 at a time. **Waves** reads 3 and **Max late s** reads 4.
2. Set **Expiry workers** to 1 and keep **Orders due at once** at 12. **Waves** rises to 12 and **Max late s** to 22.
3. Set **Orders due at once** to 40 and **Expiry workers** to 8. All 40 are cancelled, but **Max late s** reads 8: five waves of 8.

## Sources

- [Quorum Queues | RabbitMQ (docs version 4.4)](https://www.rabbitmq.com/docs/quorum-queues): x-opt-delivery-time since 4.4 (ms since epoch, routed and replicated at once, available at that time, counts toward length limits, no plugin); delayed retry since 4.3 with delayed-retry-type/min/max and min(min_delay x delivery_count, max_delay); basic.reject increments delivery-count, basic.nack does not; delivery limit 20 by default since 4.0; at-least-once dead lettering needs overflow reject-publish
- [Consumer Acknowledgements and Publisher Confirms | RabbitMQ](https://www.rabbitmq.com/docs/confirms): for quorum queues the confirm is sent once a quorum of replicas has accepted the message; basic.reject requeues count toward the delivery limit
- [rabbitmq-delayed-message-exchange README](https://github.com/rabbitmq/rabbitmq-delayed-message-exchange): Team RabbitMQ no longer maintains it; delayed messages are kept in Mnesia with a single disk replica on the current node
