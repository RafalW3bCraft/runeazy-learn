## Overview

A Cloud Run function is a single piece of code that Google Cloud builds into a container and runs as a Cloud Run service. An event-driven function gets its events from an Eventarc trigger, which delivers each one as an HTTP request and decides what happens when the function fails. Here an import publishes 400 "order placed" events to a Pub/Sub topic. The function award-points adds each order's loyalty points to a ledger, then asks a receipt service to send a receipt. You choose how the trigger delivers, what goes wrong, and whether the handler is idempotent. The 400 events, the 60-second outage and the 20 bad events are this example's.

## How it works

- **A function is a Cloud Run service:** when you deploy a function, Cloud Build turns the source into a container image with buildpacks and the Functions Framework, Artifact Registry stores it, and it runs on Cloud Run as a service. All event-driven functions get their events from Eventarc triggers, as HTTP requests in CloudEvents format, with Pub/Sub as the transport. HTTP functions can run for up to 60 minutes; event-driven functions created with the Cloud Functions v2 API for up to 9.
- **The response acknowledges the event:** the trigger pushes an event and waits for the HTTP response. Status 102, 200, 201, 202 or 204 acknowledges it. Any other status, or no answer before the acknowledgment deadline (10 seconds by default, 600 at most), is a failed delivery. An unhandled error in the handler returns an error status, so "the receipt service is down" reaches the trigger as a failure.
- **A single attempt drops failed events:** a trigger for a Cloud Run destination can make one delivery attempt with no retries: `--max-retry-attempts=1` in gcloud, and the default when you add the trigger from the Cloud Run page of the console. With the receipt service down for the first minute, all 400 events fail once and are gone.
- **Retries redeliver with a growing delay:** otherwise retries are on, the default in gcloud, Terraform and the Eventarc page. An unacknowledged event is sent again after a delay that starts at 10 seconds and grows with each failure, up to 600 seconds. In this model the delay doubles, so deliveries come at 0, 10, 30 and 70 seconds: three fail during the outage, the fourth succeeds, and no event is lost.
- **Retried handlers must be idempotent:** Eventarc delivers at least once, so a handler can see the same event again. This handler adds the points before the receipt step fails, so each of the 3 redeliveries adds them again: 400 x 3 = 1,200 duplicate awards. Recording the event ID in the same transaction as the points makes a repeat harmless.
- **A dead-letter topic ends retry loops:** a bug is not an outage. 20 events with no email address fail on every delivery, and the trigger keeps sending them for the 24 hours Eventarc keeps a message, 149 times each in this model, then discards them. A dead-letter topic on the trigger's subscription takes an event after about 5 delivery attempts (5 to 100, default 5), so the 20 are kept for inspection.

## Try it

1. Press play at the defaults: a single delivery attempt, with the receipt service down for 60 seconds. **Events lost** reads 400 and **Receipts sent** 0 of 400.
2. Set **Trigger delivery** to Retry. **Events lost** reads 0 and **Duplicate point awards** 1200.
3. Switch on **Idempotent handler**. **Duplicate point awards** reads 0 while **Deliveries** stays at 1600.
4. Set **What goes wrong** to A bug in 20 events. **Tries per failing event** reads 149 and **Events lost** 20.

## Sources

- [Configure event-driven function retries (Cloud Run docs)](https://docs.cloud.google.com/run/docs/tips/function-retries): retries are a property of the Eventarc trigger, not of the function; why event-driven functions fail; use retries for transient errors, set an end condition, and return without an error for failures a retry cannot fix
- [Retry events (Eventarc docs)](https://docs.cloud.google.com/eventarc/docs/retry-events): at-least-once delivery; the delay starts at 10 seconds and grows to at most 600 seconds; Eventarc keeps a message for 24 hours, then it is discarded unless a dead-letter topic is set; single delivery attempt for Cloud Run destinations and where each default applies; idempotent event handlers
- [Create triggers with Eventarc (Cloud Run docs)](https://docs.cloud.google.com/run/docs/triggering/trigger-with-events): the Enable retry on failure checkbox and the `--max-retry-attempts` flag, whose only valid value is 1; events arrive as HTTP POST requests
- [Cloud Run functions overview (Google Cloud docs)](https://docs.cloud.google.com/run/docs/functions/overview): source in Cloud Storage, built by Cloud Build with buildpacks and the Functions Framework, image in Artifact Registry, deployed to Cloud Run as a service
- [Compare Cloud Run functions (Google Cloud docs)](https://docs.cloud.google.com/run/docs/functions/comparison): a function is a Cloud Run service deployed from source; request timeout up to 60 minutes for HTTP functions and up to 9 minutes for event-driven functions created with the Cloud Functions v2 API; where retries are configured
- [Cloud Run function triggers (Google Cloud docs)](https://docs.cloud.google.com/run/docs/function-triggers): all event-driven functions use Eventarc for event delivery; one trigger per function
- [Configure request timeout for services (Cloud Run docs)](https://docs.cloud.google.com/run/docs/configuring/request-timeout): Pub/Sub push subscriptions, including Eventarc triggers, have a default acknowledgment deadline of 10 seconds and a maximum of 600
- [Push subscriptions (Pub/Sub docs)](https://docs.cloud.google.com/pubsub/docs/push): status 102, 200, 201, 202 or 204 acknowledges a pushed message; any other status, or an expired deadline, makes Pub/Sub send it again
- [Dead-letter topics (Pub/Sub docs)](https://docs.cloud.google.com/pubsub/docs/dead-letter-topics): maximum delivery attempts from 5 to 100, default 5, counted approximately; set on the subscription
- [Functions best practices (Cloud Run docs)](https://docs.cloud.google.com/run/docs/tips/functions-best-practices): write idempotent functions, so that an invocation can be retried after failing part way through
