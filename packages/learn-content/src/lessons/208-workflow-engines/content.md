## Overview

A workflow engine runs a multi-step business process, such as reserve stock, charge the card, ship, so that it finishes even when the machines running it crash. Temporal does it by recording every step in an event history and replaying that history on a new worker. Replay protects the steps whose results were recorded; it cannot know about a side effect that happened just before a crash. Here a Temporal worker processes order 42 and crashes once after the charge. You choose whether progress is recorded, whether the crash loses the charge result, and whether the charge carries a Stripe idempotency key.

## How it works

- **Workflow code and activities:** the workflow function only decides what happens next and must be deterministic. Activities do the real work: calls to inventory and Stripe that can fail and have side effects. Temporal schedules each activity on a task queue, a worker runs it, and failed activities are retried by default, from 1 s apart doubling to 100 s.
- **History is the state:** every step is appended to the workflow’s event history, such as ActivityTaskCompleted with its result. When a worker dies, another replays the workflow code from the start; activities with a recorded result return it without running again. That is why the reservation is not repeated.
- **The gap after the side effect:** an activity counts as done only when the worker reports it. If Stripe charged the card and the worker died before reporting, Temporal sees no result, waits for the 10 s start-to-close timeout and retries the charge. Here that makes 2 charges. Durable execution means at-least-once activities, not exactly-once effects.
- **Idempotency keys close the gap:** send the same Idempotency-Key on every attempt, derived from the workflow ID, and Stripe returns the first response instead of charging again: 1 charge from 2 calls. Temporal’s documentation asks for idempotent activities for exactly this reason.
- **Without history, start again:** a worker that keeps progress only in memory restarts the order from the top after a crash: 2 stock holds and 2 charges. A key on the charge saves the payment but still leaves 2 holds, because every side effect would need one.

## Try it

1. Press play at the defaults: history on, no Idempotency-Key, and the worker crashes before the charge result is saved. The reservation comes back from history on replay, but the charge is retried and Stripe charges again. **Charges** reads 2 and **Reserved** 1.
2. Turn **Idempotency-Key** on. The retry still calls Stripe, but with the same key Stripe returns the first result. **Charges** reads 1 and **Stripe calls** 2.
3. Turn **Idempotency-Key** off and **Crash before result saved** off. Both reserve and charge come back from the history on replay and only shipping runs. **Charges** reads 1 and **Replayed** 2.
4. Turn **Event history** off and **Crash before result saved** back on. The new worker has nothing to replay and runs the order from the top. **Reserved** reads 2 and **Charges** 2.

## Sources

- [Temporal Workflow Execution overview](https://docs.temporal.io/workflow-execution): actions are recorded as Events in the Event History; Replay resumes a Workflow Execution from the recorded events
- [Events and Event History](https://docs.temporal.io/workflow-execution/event): an append-only log, durably persisted so application state survives crashes; ActivityTaskStarted is written together with the terminal event such as ActivityTaskCompleted
- [What is a Temporal Retry Policy?](https://docs.temporal.io/encyclopedia/retry-policies): Activity defaults of 1 second initial interval, backoff coefficient 2.0, maximum interval 100 x initial, unlimited attempts; Workflows do not retry by default
- [Detecting Activity failures](https://docs.temporal.io/encyclopedia/detecting-activity-failures): Start-To-Close Timeout is the maximum time for one attempt; always set it; the server does not detect a crashed Worker and relies on this timeout to retry
- [Activity Definition](https://docs.temporal.io/activity-definition#idempotency): Temporal recommends idempotent Activities because they may run more than once; Workflow Run ID plus Activity ID as an idempotency key
- [What is a Temporal Worker?](https://docs.temporal.io/workers): Workers poll Task Queues and run the code; Workers are stateless and a blocked execution can resume on a different Worker; the Temporal Service runs none of your code
- [Workflow basics - Go SDK](https://docs.temporal.io/develop/go/workflows/basics): workflow logic must be deterministic; workflow.Now() and workflow.Sleep() replace time.Now() and time.Sleep()
- [temporalio/temporal README](https://github.com/temporalio/temporal): a durable execution platform, originated as a fork of Uber's Cadence, MIT licence
- [Temporal Server](https://docs.temporal.io/temporal-service/temporal-server): Frontend, History, Matching and Worker services
- [Persistence](https://docs.temporal.io/temporal-service/persistence): PostgreSQL, MySQL and Cassandra are supported stores
- [Idempotent requests](https://docs.stripe.com/api/idempotent_requests): Stripe saves the status code and body of the first request with a key and returns it for retries; Idempotency-Key header; keys can be pruned once at least 24 hours old
