## Overview

The shop's phone app sends "charge 25 dollars" to the shop's server. The connection drops before the answer arrives. Was the card charged? The phone cannot know. The request may have been lost on the way in, or the charge may be done and only the answer lost. If the app sends the request again, the customer may pay twice. If it does not, the customer may have paid nothing.

An operation is **idempotent** if doing it twice has the same effect as doing it once. Reading an order is idempotent. Charging a card is not. The client gives each payment an **idempotency key** and keeps it across retries. The API and payment provider use it to recognise the same operation and return its recorded result.

In this lesson a phone app pays through a **Node.js** API at `shop.example.com`, which keeps its data in **PostgreSQL** and charges cards through a payment provider. The topic Timeouts, retries and backoff says when to try again. This one makes trying again safe.

## How it works

- **Idempotent:** twice is the same as once. In HTTP, `GET`, `PUT` and `DELETE` are idempotent by their meaning: a read changes nothing, the same content stored twice is the same content, and a thing deleted twice is still gone. A `POST` that creates something is not: two of them create two things (see APIs and REST).
- **Idempotency key:** before the first try, the client makes up a unique id for the operation: a **UUID**, a random id of 36 characters. It sends the id in an `Idempotency-Key` header and repeats the same id on every retry. A new id would mean a new payment.
- **Stored result:** the server stores the key together with the answer it sent. When the same key arrives again, it does no work and sends the stored answer, so the client gets the `201` it missed.
- **One winner:** Claim the merchant-scoped key and request parameters with a unique insert. A concurrent copy sees the operation in progress. The provider can charge the card before the API records the result. Persist the provider key before sending and reuse it for the same amount during recovery, within the provider’s retention window. Commit the confirmed reference and response together locally.
- **Rules for a key:** Scope a key to the caller and operation, compare the original payload on every reuse and document its retention period. This shop returns 422 for a changed payload and 409 while the first copy is running. If the provider’s original key has expired, reconcile the existing payment before attempting another charge.
- **Messages:** a queue delivers each message at least once (see Message Queues), so a worker can get the same message twice. The cure is the same: the worker stores the id of every message it has handled, in the same transaction as the work, and skips an id it has seen.
- **Natural idempotency:** "set the status to shipped" is safe to repeat, and "add 1 to the stock" is not. Where you can, design a write as "set to" and it needs no key. A blind "set to" can still overwrite a newer change made by someone else, so guard it with a version check (`If-Match`, or `WHERE version = …`).

## Real world

Payment APIs are where most developers meet idempotency keys. Stripe's API accepts an `Idempotency-Key` header on every `POST` and suggests a random UUID as the value, and an IETF HTTPAPI working group draft proposes standardising that header. Other services use other names for the same thing: Amazon EC2 calls such as RunInstances take a "client token".

The idea reaches well beyond HTTP. A Kafka producer can number its messages so that the broker drops a repeat. A careful database script says `CREATE TABLE IF NOT EXISTS`, so that running it twice does no harm. Tools that deploy servers describe the state you want and not the steps to get there, for the same reason: "make it so" can be repeated, and "do this" cannot.

## Try it

1. Press play and watch a few payments. Each yellow **Payment (POST)** goes from the **CUSTOMER'S PHONE** to the **PAYMENT API**, which stores the key in the **DATABASE** (blue), charges the card at the **PAYMENT PROVIDER** (pink) and sends a green **Answer**. About one answer in five flashes red at the phone: it was lost. A second later an orange **Retry of the same payment** follows with the same key. The API finds the key, skips the provider and sends the stored answer. **Charges / s** on the **PAYMENT PROVIDER** stays at 2, **Customers charged twice** stays at 0 and **Money taken** equals **Money owed**. **Keys stored** on the **DATABASE** climbs to 60 and stays there: this database deletes a key after 30 seconds, where a real one keeps it for about a day.
2. Turn off **Send an idempotency key**. Every orange retry now looks like a new payment, so it goes on to the provider and the card is charged again. **Customers charged twice** on the **PAYMENT PROVIDER** climbs by one every few seconds, and **Money taken** pulls ahead of **Money owed**: a few hundred dollars too much within a minute. **Stored answers sent / s** on the **PAYMENT API** stays at 0. Every customer saw one "Paid" screen. Only their card statements show two charges.
3. Turn **Send an idempotency key** on and drag **Answers lost on the way back** to 50%. Half of all answers now flash red at the phone. **Retries / s** on the **CUSTOMER'S PHONE** rises to about 2, and **Stored answers sent / s** on the **PAYMENT API** rises with it. **Charges / s** on the **PAYMENT PROVIDER** stays at 2: one charge for each payment, however often it is sent. **Customers charged twice** stops climbing within about ten seconds, and stays at 0 if you start fresh. With a key, a retry costs one database lookup and nothing else.
4. Drag **Answers lost on the way back** back to 20%. Click the **PAYMENT API** and press **Simulate failure**. Every payment flashes red at the API: it never arrived, so nothing is charged. **Charges / s** on the **PAYMENT PROVIDER** falls to 0, and **Retries / s** on the **CUSTOMER'S PHONE** climbs to about 8 as each phone tries four more times. To the phone this looks exactly like a lost answer: silence. It cannot tell "never arrived" from "done, but the answer was lost", so the retry has to be safe in both cases. Press **Bring back online**.
5. Click the **DATABASE** and press **Simulate failure**. The API can no longer look up or store a key, so it cannot tell a repeat from a new payment. It refuses every payment with a red `503` and charges nothing: **Refused (503) / s** on the **PAYMENT API** climbs to about 10 and **Charges / s** on the **PAYMENT PROVIDER** falls to 0. That is the price of a key: every payment now depends on the table of keys. Press **Bring back online**, and the retries that are still on their way go through, once each.

## Sources

- [Stripe’s idempotent request and key-retention behavior](https://docs.stripe.com/api/idempotent_requests)
