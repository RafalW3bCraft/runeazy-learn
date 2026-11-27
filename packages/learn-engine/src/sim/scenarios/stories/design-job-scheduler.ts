import type { Story } from '../systemDesignStories'

// Airflow with x scheduler replicas on one PostgreSQL metadata database; 3 DAGs fall due at 02:00. With the unique
// run key on (y = 1), each loop selects due rows FOR UPDATE SKIP LOCKED: one replica gets the 3 rows, the others get
// 0 rows, and 3 runs are created, keyed by (dag_id, run_id). With it off, every replica creates its own run for each
// DAG: 3 * x runs, 3 * x - 3 of them duplicates, and every one is queued to Redis and run by a Celery worker, which
// reports back through the API server. Same numbers as the lesson text (tools/rollout/design-job-scheduler.py).
const DUE = 3
const DAGS = ['nightly_report', 'billing_export', 'cleanup_tmp']
const RUN_ID = 'scheduled__2026-11-23T02:00:00+00:00'
const keyOn = (r: { y: number }) => r.y === 1

const story: Story = {
  flows: [
    {
      // The replica that gets the due rows (with the key), or every replica (without it).
      hops: ['scheduler', 'db'],
      color: 'request',
      times: (r) => (keyOn(r) ? 1 : r.x),
      tag: (r) => (keyOn(r) ? 'SKIP LOCKED' : 'SELECT due'),
      back: true,
      backColor: 'hit',
      backTag: `${DUE} due`,
      log: { node: 'db', line: (r, i) => `sched-${i + 1}: SELECT dag_id FROM dag WHERE next_dagrun_create_after <= now()${keyOn(r) ? ' FOR UPDATE SKIP LOCKED' : ''} -> ${DUE} rows` },
    },
    {
      // The other replicas skip the locked rows.
      hops: ['scheduler', 'db'],
      color: 'request',
      times: (r) => (keyOn(r) ? r.x - 1 : 0),
      tag: 'SKIP LOCKED',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
      log: { node: 'db', line: (_r, i) => `sched-${i + 2}: SELECT ... FOR UPDATE SKIP LOCKED -> 0 rows (locked by sched-1)` },
    },
    {
      hops: ['scheduler', 'db'],
      color: 'request',
      times: () => DUE,
      tag: 'INSERT dag_run',
      back: true,
      backColor: 'hit',
      backTag: 'INSERT 0 1',
      log: { node: 'scheduler', line: (_r, i) => `sched-1 INFO Created <DagRun ${DAGS[i % DUE]} @ 2026-11-23 02:00:00+00:00: ${RUN_ID}, state:queued>` },
    },
    {
      // No key: the other replicas' runs are accepted too.
      hops: ['scheduler', 'db'],
      color: 'request',
      times: (r) => r.value - DUE,
      tag: 'INSERT dag_run',
      back: true,
      backColor: 'miss',
      backTag: 'duplicate',
      log: { node: 'scheduler', line: (_r, i) => `sched-${Math.floor(i / DUE) + 2} INFO Created <DagRun ${DAGS[i % DUE]} @ 2026-11-23 02:00:00+00:00: run_${(0xa91f + i * 4099).toString(16)}, state:queued>`, tone: 'warn' },
    },
    {
      hops: ['scheduler', 'broker', 'workers'],
      color: 'request',
      times: (r) => r.value,
      tag: (_r, i) => DAGS[i % DUE],
      log: { node: 'broker', line: (_r, i) => `LPUSH celery {"task": "execute_workload", "dag_id": "${DAGS[i % DUE]}"}` },
    },
    {
      hops: ['workers', 'api', 'db'],
      color: 'sync',
      times: (r) => r.value,
      tag: 'success',
      log: { node: 'workers', line: (_r, i) => `[celery] ${DAGS[i % DUE]}.run ${RUN_ID.slice(0, 22)} Marking task as SUCCESS` },
    },
  ],
  readings: [
    { node: 'scheduler', label: 'Scheduler replicas', value: (r) => r.x },
    { node: 'db', label: 'Runs created', value: (r) => r.value },
    { node: 'broker', label: 'Tasks queued', value: (r) => r.value },
    { node: 'workers', label: 'Duplicate runs', value: (r) => r.value - DUE },
    { node: 'api', label: 'Runs succeeded', value: (r) => r.value },
  ],
  config: {
    node: 'scheduler',
    path: '/opt/airflow/airflow.cfg',
    text: (r) => [
      `[core]`,
      `executor = CeleryExecutor`,
      `[scheduler]`,
      `use_row_level_locking = ${keyOn(r) ? 'True' : 'False   # and random run IDs'}`,
      `[celery]`,
      `broker_url = redis://redis:6379/0`,
      `# ${r.x} scheduler replicas, ${DUE} DAGs due at 02:00 -> ${r.value} runs`,
    ].join('\n'),
  },
}

export default story
