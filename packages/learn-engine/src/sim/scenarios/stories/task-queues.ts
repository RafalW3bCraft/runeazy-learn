import type { Story } from '../systemDesignStories'

// River on PostgreSQL: the orders API commits a refund row and a refund_order job (InsertTx) in one transaction. A River
// worker claims the job with FOR UPDATE SKIP LOCKED (running, attempt + 1) and calls Stripe with Idempotency-Key
// refund-5521. Stripe fails x times; after error n the job is retryable for n^4 seconds, unless that attempt was the
// last of y (max_attempts), when it is discarded and shows in River UI. Otherwise attempt x + 1 completes. A job left
// running by a killed pod is rescued after an hour. Same numbers as tools/rollout/task-queues.py.
const JOB = 8812
const ORDER = 5521
const STUCK = 8790
const SHOWN = 4
const attempts = (r: { x: number; y: number }) => Math.min(r.x + 1, r.y)
const errors = (r: { x: number; y: number }) => Math.min(r.x, r.y)
const ok = (r: { x: number; y: number }) => r.x < r.y

const story: Story = {
  flows: [
    {
      hops: ['customer', 'api', 'postgres'],
      color: 'request',
      times: () => 1,
      tag: 'POST refund',
      back: true,
      backColor: 'hit',
      backTag: '202',
      log: { node: 'api', line: () => `POST /orders/${ORDER}/refund 202 (BEGIN; INSERT refunds; InsertTx refund_order id=${JOB}; COMMIT)` },
    },
    {
      // One claim per attempt; a few are drawn, the readings count them all.
      hops: ['workers', 'postgres'],
      color: 'request',
      times: (r) => Math.min(attempts(r), SHOWN),
      tag: 'fetch',
      back: true,
      backColor: 'hit',
      backTag: `job ${JOB}`,
      log: { node: 'postgres', line: (_r, i) => `river_job id=${JOB} available -> running attempt=${i + 1} (FOR UPDATE SKIP LOCKED)` },
    },
    {
      hops: ['workers', 'stripe'],
      color: 'miss',
      times: (r) => Math.min(errors(r), SHOWN),
      tag: 'refund',
      dropAt: 1,
      dropTag: 'timeout',
      log: {
        node: 'workers',
        line: (r, i) =>
          i + 1 >= r.y
            ? `job=${JOB} attempt=${i + 1} err="stripe: i/o timeout" -> discarded (max_attempts=${r.y})`
            : `job=${JOB} attempt=${i + 1} err="stripe: i/o timeout" -> retryable in ${(i + 1) ** 4}s`,
        tone: 'warn',
      },
    },
    {
      hops: ['workers', 'stripe'],
      color: 'request',
      times: (r) => (ok(r) ? 1 : 0),
      tag: 'refund',
      back: true,
      backColor: 'hit',
      backTag: '200',
      log: { node: 'stripe', line: () => `POST /v1/refunds Idempotency-Key: refund-${ORDER} 200 re_3QxF` },
    },
    {
      hops: ['workers', 'postgres'],
      color: 'hit',
      times: (r) => (ok(r) ? 1 : 0),
      tag: 'completed',
      log: { node: 'postgres', line: (r) => `river_job id=${JOB} running -> completed attempt=${attempts(r)} errors=${errors(r)} waited=${r.value}s` },
    },
    {
      hops: ['workers', 'postgres'],
      color: 'error',
      times: (r) => (ok(r) ? 0 : 1),
      tag: 'discarded',
      log: { node: 'postgres', line: (r) => `river_job id=${JOB} running -> discarded attempt=${r.y} errors=${r.y}`, tone: 'err' },
    },
    {
      // The leader's rescuer: a job left running by an OOM-killed pod is made retryable after an hour.
      hops: ['workers', 'postgres'],
      color: 'miss',
      times: () => 1,
      tag: 'rescue',
      log: { node: 'workers', line: () => `rescuer: job=${STUCK} running for 1h0m (pod OOMKilled) -> retryable`, tone: 'warn' },
    },
    {
      hops: ['riverui', 'postgres'],
      color: 'request',
      times: () => 1,
      tag: 'discarded?',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${ok(r) ? 0 : 1} jobs`,
      log: { node: 'riverui', line: (r) => `GET /api/jobs?state=discarded 200 (${ok(r) ? 0 : 1} jobs)` },
    },
  ],
  readings: [
    { node: 'postgres', label: 'Retry wait s', value: (r) => r.value },
    { node: 'workers', label: 'Attempts', value: (r) => attempts(r) },
    { node: 'stripe', label: 'Errors', value: (r) => errors(r) },
    { node: 'riverui', label: 'Discarded', value: (r) => (ok(r) ? 0 : 1) },
  ],
  config: {
    node: 'workers',
    path: 'cmd/worker/main.go',
    text: (r) => [
      `client, _ := river.NewClient(riverpgxv5.New(pool), &river.Config{`,
      `    Queues:      map[string]river.QueueConfig{"default": {MaxWorkers: 50}},`,
      `    MaxAttempts: ${r.y},           // default 25`,
      `    JobTimeout:  time.Minute,  // default`,
      `    Workers:     workers,`,
      `})`,
      `// ${r.x} Stripe errors: ${attempts(r)} attempts, ${ok(r) ? 'completed' : 'discarded'}, waited ${r.value} s`,
    ].join('\n'),
  },
}

export default story
