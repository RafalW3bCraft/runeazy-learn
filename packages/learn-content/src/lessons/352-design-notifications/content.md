## Overview

A notification system turns "tell these users about n-77" into one push per device, sent through a provider such as Firebase Cloud Messaging or Apple's push service. The work is fan-out, respecting each user's preferences, and retrying failed sends without alerting anyone twice.

## How it works

- **Fan-out through a queue:** The notify API stores the notification once and puts one message per recipient on a queue partitioned by user id. Workers pull at the rate the provider allows, so a campaign to millions becomes a backlog that drains, not a burst that fails. Urgent messages such as login codes get their own queue so a marketing campaign never delays them.
- **Preferences and tokens:** Before sending, a worker checks that the user allows this category (receipts yes, marketing no), respects quiet hours, and looks up a token for each app install. When the provider answers 404 UNREGISTERED, the token is dead and is deleted.
- **Retries without double alerts:** A send that times out may have been delivered anyway, so retrying is safe for the system but can alert the user twice. Giving every push a tag derived from the notification id (an Android notification tag, `apns-collapse-id` on Apple devices) makes a repeated push replace the one already shown. In the default setup, 2 of 8 sends time out and are retried: without a tag, phones show 10 notifications instead of 8.
- **Provider limits:** Providers throttle. FCM answers 429 QUOTA_EXCEEDED or 503 UNAVAILABLE when a sender goes too fast and asks for exponential backoff with jitter; for 429 the documented minimum first delay is one minute. Messages also expire: an FCM message lives at most 4 weeks if the phone stays offline.

## Try it

1. Press play at the defaults: 8 recipients, replace by tag on. Pushes fan out from the queue through the workers to the provider; two time out and are sent again, and one goes to a dead token. **Pushes sent** reads 10 and **Notifications shown** reads 8.
2. Set **Replace by tag** to Off and keep **Recipients** at 8. The same 10 pushes are sent, but **Notifications shown** rises to 10.
3. Set **Recipients** to 16 and keep **Replace by tag** Off. **Pushes sent** reads 18 and **Notifications shown** reads 18: still two extra alerts.

## Sources

- [FCM error codes (Firebase Cloud Messaging HTTP v1 reference)](https://firebase.google.com/docs/reference/fcm/rest/v1/ErrorCode): UNREGISTERED 404, remove the token; QUOTA_EXCEEDED 429, exponential backoff with a minimum initial delay of 1 minute; UNAVAILABLE 503, honour Retry-After, back off, add jitter, senders that cause problems risk being denylisted
- [Lifetime of a message (Firebase Cloud Messaging)](https://firebase.google.com/docs/cloud-messaging/customize-messages/setting-message-lifespan): messages for offline devices are stored; TTL from 0 to 2,419,200 seconds (28 days), four weeks by default
- [Collapsible message types (Firebase Cloud Messaging)](https://firebase.google.com/docs/cloud-messaging/customize-messages/collapsible-message-types): a collapsible message may be replaced by a newer one before delivery; FCM keeps at most four collapse keys; apns-collapse-id on ApnsConfig
- [projects.messages and messages.send (FCM HTTP v1 reference)](https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages): AndroidNotification.tag replaces a notification already shown with the same tag; POST .../v1/{parent=projects/*}/messages:send
- [Sending notification requests to APNs (Apple Developer)](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns): apns-collapse-id merges repeated notifications into one, at most 64 bytes
- [Manage FCM registrations (Firebase Cloud Messaging)](https://firebase.google.com/docs/cloud-messaging/manage-tokens): FCM is transitioning from registration tokens to Firebase Installation IDs, both co-supported; delete registrations that return UNREGISTERED
- [Set up an FCM client app on Apple platforms (Firebase)](https://firebase.google.com/docs/cloud-messaging/ios/client): Apple apps receive messages through FCM's APNs interface after uploading an APNs key
