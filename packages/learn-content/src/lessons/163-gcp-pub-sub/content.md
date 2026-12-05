## Overview

Pub/Sub is Google Cloud's messaging service: publishers send messages to a topic, and subscribers receive them through subscriptions. Two things that sound alike do opposite jobs. Adding a subscription gives another service its own copy of every message; adding a subscriber to a subscription shares that subscription's messages out. Here an order service publishes 900 order events a second for 60 customers, and one subscriber client processes 300 a second: this example's numbers. You choose the number of subscriptions, the subscribers on each, and whether message ordering is on and one message is stuck, meaning its subscriber never acknowledges it. To keep the model small, every subscription has the same number of subscribers and the same ordering setting, and the stuck message is stuck on each of them; in Pub/Sub every subscription sets these for itself.

## How it works

- **Every subscription gets a copy:** a topic can have many subscriptions, and each one receives a copy of every message published to the topic. 2 subscriptions turn 900 messages a second into 1,800 copies, and neither makes the other faster.
- **Subscribers share one subscription:** subscribers attached to the same subscription each get a subset of its messages, and no two get the same ones. One subscriber here falls behind by 600 a second; 3 share the 900 as 300 each and keep up.
- **A new subscription starts empty:** only messages published after a subscription is created are available to it. Earlier messages can be replayed only if the topic was set to retain messages, for up to 31 days, and the subscription seeks back in time.
- **Ordering keys keep order per key:** publish with an ordering key, here the customer ID, and enable message ordering on the subscription. Messages with the same key are then delivered in the order Pub/Sub received them, while different keys still run in parallel. The setting cannot be changed after the subscription is created.
- **One unacked message holds its key:** with ordering on, acknowledgments for later messages of a key are not processed until the earlier ones are. One stuck message for customer-42 keeps that customer's 15 messages a second waiting behind it. With ordering off the stuck message is redelivered by itself and the rest pass it.
- **Unacked messages expire:** a subscription keeps unacknowledged messages for 7 days by default, settable from 10 minutes to 31 days, and then Pub/Sub may discard them. A message not acknowledged within the acknowledgment deadline, 10 seconds by default, is sent again, and a dead-letter topic can take it after 5 to 100 delivery attempts.

## Try it

1. Press play at the defaults: 1 subscription, 1 subscriber, ordering off. **Backlog growth** reads 600/s and **Per subscriber** 900/s.
2. Set **Subscriptions** to 2. **Copies per second** reads 1800 and **Backlog growth** stays 600/s each.
3. Set **Subscribers per subscription** to 3. **Per subscriber** reads 300/s and **Backlog growth** 0/s each.
4. Set **Message ordering** to On, 1 stuck message. **Held back per second** reads 15 and **Oldest unacked age** reads growing.

## Sources

- [Overview of the Pub/Sub service (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/pubsub-basics): each subscription receives a copy of the messages; subscribers on one subscription receive a subset; fan in, load balanced and fan out patterns; the acknowledgment deadline and message states
- [Subscription overview (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/subscription-overview): only messages published after a subscription is created are available; at-least-once delivery by default; a new subscription has no backlog; subscriptions expire after 31 days of inactivity by default
- [Order messages (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/ordering): ordering keys up to 1 KB, same region, 1 MBps per key; redelivery of a message redelivers all later messages of the key; hot keys; dead-letter topics to prevent indefinite message holding; the property cannot be changed after creation
- [Subscription properties (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/subscription-properties): message retention 7 days by default, 10 minutes to 31 days; acknowledgment deadline 10 seconds by default, up to 600; acknowledgments for later messages wait for earlier ones; dead-letter topic after 5 to 100 delivery attempts, 5 by default
- [Best practices to subscribe to a Pub/Sub topic (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/subscribe-best-practices): acknowledge messages in order; if earlier acknowledgments never arrive, later messages are redelivered too
- [Create a topic (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/create-topic): topic message retention from 10 minutes to 31 days lets subscriptions replay messages published before they were created
- [Monitor Pub/Sub in Cloud Monitoring (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/monitoring): unacknowledged message count and oldest unacknowledged message age; a small steady backlog with a growing oldest age means stuck messages; add subscribers when both grow
- [Dead-letter topics (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/dead-letter-topics): forwarding after an approximate number of delivery attempts, on a best-effort basis
- [Publish messages to topics (Google Cloud docs)](https://docs.cloud.google.com/pubsub/docs/publisher): publishing with an ordering key in gcloud and the Python client library
