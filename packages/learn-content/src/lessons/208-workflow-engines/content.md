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

- [Temporal: Workflow Execution and Event History](https://docs.temporal.io/workflow-execution)
- [Temporal: Activity Execution and idempotency](https://docs.temporal.io/activity-execution)
- [Temporal: Retry Policies](https://docs.temporal.io/encyclopedia/retry-policies)
- [Temporal: Detecting Activity failures, Start-To-Close Timeout](https://docs.temporal.io/encyclopedia/detecting-activity-failures)
- [Stripe: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
