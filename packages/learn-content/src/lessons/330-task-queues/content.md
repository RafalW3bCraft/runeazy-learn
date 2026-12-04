## Overview

A task queue lets a request hand slow or flaky work to background workers and answer at once, and its real job is making sure that work is done exactly when it should be: never before the data it needs exists, never twice at the same time, retried when it fails and set aside, not lost, when it keeps failing. River is an open-source job queue, used here from Go, that keeps its jobs as rows in PostgreSQL. Here a refund request writes the refund and a refund_order job in one transaction; River workers claim it with SKIP LOCKED, call Stripe, and retry with backoff when Stripe fails.

## How it works

- **Enqueue in the same transaction:** River's InsertTx adds the job row inside the transaction that writes the refund. If the transaction rolls back, the job never existed; workers cannot see it until COMMIT. That removes the classic bug of a job that runs before its data exists, or a refund saved with no job to pay it.
- **Claim jobs with SKIP LOCKED:** Workers fetch with SELECT ... FOR UPDATE SKIP LOCKED over available jobs, ordered by priority, scheduled_at and id, then set them running and add one to attempt. A row another worker has locked is skipped, so each job goes to one worker and workers never queue behind each other's locks. Finishing the job is the acknowledgement: its row becomes completed.
- **Retry with quartic backoff:** An error marks the job retryable and moves scheduled_at out by attempt to the power 4 seconds, plus or minus 10% jitter: 1 s, 16 s, 81 s, 256 s. With 3 Stripe timeouts the job waits 1 + 16 + 81 = 98 s and succeeds on attempt 4. The default max_attempts is 25; the last retry comes about three weeks after the first run. Each retry sends the same Stripe Idempotency-Key; Stripe keeps keys for at least 24 hours, so a retry in that window gets the first result back instead of a second refund. Later retries need their own guard, such as checking the refund's status first.
- **Rescue stuck jobs, discard dead ones:** A worker that crashes mid-job leaves the row running. River's rescuer finds jobs running longer than RescueStuckJobsAfter (one hour by default) and makes them retryable again. A job that fails on its last allowed attempt is discarded: River's dead letters, kept 7 days by default and visible in River UI, where an operator can retry them once the cause is fixed.

## Try it

1. Press play at the defaults: 3 Stripe errors, 25 max attempts. The refund and its job are committed together, a worker claims the job, Stripe fails 3 times and the job is retried until attempt 4 completes. **Retry wait s** reads 98 and **Attempts** reads 4.
2. Set **Stripe errors** to 6 and keep **Max attempts** at 25. **Attempts** rises to 7 and **Retry wait s** to 2275, about 37m 55s.
3. Set **Stripe errors** to 3 and **Max attempts** to 3. The third attempt fails too and the job is discarded: **Discarded** reads 1 and **Retry wait s** reads 17.

## Sources

- [Job retries | River Docs](https://riverqueue.com/docs/job-retries): attempts^4 seconds with ±10% jitter; default limit 25 attempts including the first; last retry about three weeks after the first run; then discarded
- [Maintenance services | River Docs](https://riverqueue.com/docs/maintenance-services): leader-elected maintenance; cleaner keeps completed jobs 24 hours and discarded jobs 7 days; rescuer after RescueStuckJobsAfter, one hour by default; scheduler makes due jobs available, every 5 seconds in Go
- [River source: riverpgxv5 river_job.sql, client.go, retry_policy.go (master, read 2026-12-04)](https://github.com/riverqueue/river): JobGetAvailable orders by priority, scheduled_at, id with FOR UPDATE SKIP LOCKED and sets running, attempt + 1; FetchPollIntervalDefault 1 s; JobTimeoutDefault 1 minute; MaxAttempts default 25; backoff uses the error count to the power 4; LISTEN/NOTIFY with polling as fallback; README: transactional job queue backed by Postgres or SQLite
- [Running the River web UI | River Docs](https://riverqueue.com/docs/river-ui) and [riverui handler_api_endpoint.go](https://github.com/riverqueue/riverui/blob/master/handler_api_endpoint.go): River UI views and manages jobs, listing by state and offering retry, cancel and delete
- [PostgreSQL: Documentation: 19: SELECT, The Locking Clause](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE): SKIP LOCKED skips rows that cannot be locked immediately, meant for queue-like tables with many consumers
- [Idempotent requests | Stripe API Reference](https://docs.stripe.com/api/idempotent_requests): the first result for a key is saved and returned to retries, including 500 errors; keys can be removed once at least 24 hours old; safe to retry after a connection error
