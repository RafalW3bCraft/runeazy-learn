## Overview

A webhook is an HTTP request one system sends to another when something happens. Here Stripe POSTs `checkout.session.completed` to a shop’s endpoint when a customer pays, and the shop ships the order. The endpoint cannot trust the sender without checking a signature, and it will see the same event more than once, so it must make the effect happen once however often the event arrives.

## How it works

- **Verify the signature first:** Stripe signs each delivery with the endpoint’s secret: the `Stripe-Signature` header holds a timestamp `t` and `v1`, the hex HMAC-SHA256 of `t.` followed by the raw request body. The endpoint recomputes it over the exact bytes it received (not re-serialized JSON), compares in constant time, and rejects timestamps older than a tolerance (5 minutes by default in Stripe’s libraries) to stop replays. A mismatch gets 400 and nothing else.
- **Acknowledge fast, work later:** Stripe counts a delivery as failed unless it gets a 2xx in time, and then sends it again. So the endpoint only verifies, records the event and queues a job, then answers 200 in milliseconds; a worker does the slow part, such as calling a courier, with its own retries.
- **At-least-once delivery:** Stripe retries failed deliveries with exponential backoff for up to three days in live mode, may occasionally deliver the same event more than once, and does not guarantee order. Three deliveries of one event without protection make 3 shipments.
- **Idempotent handling:** Record each event id in a table where it is the primary key: `INSERT ... ON CONFLICT DO NOTHING` returns 1 row for a new event and 0 for a repeat. Repeat: skip the work but still answer 200. Commit the record and the queued job together, or a crash between them loses the event. With ids kept, the same three deliveries make 1 shipment.

## Try it

1. Press play at the defaults: Stripe sends the event 3 times, IDs are not kept. Each delivery is verified, answered with 200 and queued, and the worker ships the order again each time. **Shipments per order** reads 3.
2. Turn on **Remember event IDs**. The first delivery inserts a new row and is queued; the repeats get INSERT 0 0 and only a 200. **Shipments per order** reads 1 and **Duplicates skipped** 2.
3. Turn off **Signature matches**. Every delivery is stopped at the endpoint with 400 and nothing is recorded or queued. **Shipments per order** reads 0.

## Sources

- [Receive Stripe events in your webhook endpoint (no date shown)](https://docs.stripe.com/webhooks): Stripe-Signature `t` and `v1`, HMAC-SHA256 of the timestamp, `.` and the raw body, constant-time comparison, 5-minute default tolerance in Stripe’s libraries, `whsec_` secrets, 2xx before complex logic, retries for up to three days with exponential backoff in live mode, occasional duplicates, no ordering guarantee, manual resends up to 15 days (Dashboard) or 30 days (CLI)
- [Manage webhook endpoints (no date shown)](https://docs.stripe.com/webhooks/signature): verification fails if the framework changes the raw body; skip events already processed and return 200 to stop retries
- [PostgreSQL 19 documentation: INSERT](https://www.postgresql.org/docs/current/sql-insert.html): `ON CONFLICT DO NOTHING`, the `INSERT oid count` command tag
- [Handling failed webhook deliveries (GitHub Docs)](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries): GitHub does not automatically redeliver failed deliveries
- [Webhook events and payloads (GitHub Docs)](https://docs.github.com/en/webhooks/webhook-events-and-payloads): `X-GitHub-Delivery` GUID and `X-Hub-Signature-256` HMAC-SHA256 header
- [Troubleshoot webhooks (Shopify)](https://shopify.dev/docs/apps/build/webhooks/troubleshoot): up to eight retries in a four-hour period; a delivery fails without a response within five seconds
- [About webhooks (Shopify)](https://shopify.dev/docs/apps/build/webhooks/best-practices): `X-Shopify-Hmac-Sha256` header; ignore duplicates using `X-Shopify-Webhook-Id`
