## Overview

Some requests take longer than a client, proxy or load balancer will wait: a report export, a video transcode, a database restore. An asynchronous API accepts the work at once with **202 Accepted**, gives the client a status URL and a **Retry-After** hint, and lets a worker do the slow part. Azure Resource Manager runs its long-running operations this way. Here an export takes 6 seconds and the client polls every 2: 3 polls, and the result is seen as soon as it exists.

## How it works

- **Accept with 202 and a status URL:** `POST /exports` inserts a job row with status queued, publishes the job and answers `202 Accepted` with `Location: /jobs/42` and `Retry-After: 2`. The request takes milliseconds, so no proxy timeout or dropped connection can lose a six-second result.
- **Poll at the pace the server sets:** The client waits Retry-After seconds between `GET /jobs/42` calls. The first poll at or after the job’s end sees it done, so a job of d seconds polled every r seconds costs ceil(d / r) polls and is seen up to r seconds late. For 6 seconds: every 1 s is 6 polls, every 8 s is 1 poll but 2 seconds late.
- **The job record is the source of truth:** Every status answer reads one row in PostgreSQL: queued, running, succeeded or failed, so any API instance can answer any poll. The worker uploads the file before it marks the row succeeded, and writes failed with a reason when the build breaks; the finished poll gets `303 See Other` to a presigned URL in the bucket.
- **Idempotent submission:** If the 202 is lost, the client retries the POST. With an `Idempotency-Key` header the API finds the existing job and returns the same 202 and Location instead of starting a second export.

## Try it

1. Press play at the defaults: the export takes 6 s and Retry-After is 2 s. The client gets 202 and a status URL, polls at 2 and 4 s to hear running, and the poll at 6 s gets 303 to the file. **Status polls** reads 3 and **Seen late by** 0 s.
2. Set **Retry-After** to 8 s. One poll, at 8 s: the export finished at 6 s but nobody noticed for 2 more seconds. **Status polls** reads 1 and **Seen late by** 2 s.
3. Set **Retry-After** to 1 s. Polls every second: 5 of them read the row only to answer running, and the sixth gets 303. **Status polls** reads 6.

## Sources

- [Status of asynchronous operations - Azure Resource Manager (2026-02-27)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/async-operations): 201 or 202 for asynchronous operations; Azure-AsyncOperation, Location and Retry-After headers; Location answers 202 while running and 200 when done; status InProgress until Succeeded, Failed or Canceled, with an error code and message on failure
- [What is Azure Resource Manager? (2026-08-04)](https://learn.microsoft.com/en-us/azure/azure-resource-manager/management/overview): requests from every Azure API, tool and SDK go through Resource Manager, which forwards them to resource providers
- [Asynchronous Request-Reply Pattern - Azure Architecture Center (updated 2026-11-19)](https://learn.microsoft.com/en-us/azure/architecture/patterns/async-request-reply): 202 with Location and Retry-After, status endpoint answering 200 while pending and 303 See Other when done, Idempotency-Key to avoid a second work item
- [Understand Common Response Types in the Azure SDK for Python (2025-12-09)](https://learn.microsoft.com/en-us/azure/developer/python/sdk/fundamentals/common-types-response): `begin_` methods return an LROPoller; `poller.result()` waits for completion
- [RFC 9110: HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110): 202 Accepted (section 15.3.3), 303 See Other (15.4.4), Retry-After delay-seconds (10.2.3)
- [The Idempotency-Key HTTP Header Field, draft-ietf-httpapi-idempotency-key-header-09 (2026-11-21)](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/): a unique client-generated key, UUID recommended, lets the server recognise retries
