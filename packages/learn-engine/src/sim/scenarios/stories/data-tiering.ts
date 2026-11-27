import type { Story } from '../systemDesignStories'

// ClickHouse with a two-volume storage policy: hot (local NVMe) and cold (an S3 disk on a Ceph Object Gateway).
// Log shippers insert 10 GiB a day into a MergeTree partitioned by day; the TTL moves a day's parts to cold at y days and
// deletes them at x days. Hot holds 10 * min(x, y) GiB, cold (archived) 10 * max(0, x - y) GiB. Dashboards read the
// last day from hot, older days from cold, and nothing past the retention. Same numbers as the lesson text
// (tools/rollout/data-tiering.py).
const GIB = 10
const TODAY = Date.UTC(2026, 10, 23)
const day = (age: number) => new Date(TODAY - age * 86400000).toISOString().slice(0, 10).replace(/-/g, '')

const story: Story = {
  flows: [
    {
      hops: ['shippers', 'server', 'hot'],
      color: 'request',
      times: () => 2,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'server', line: (_r, i) => `INSERT INTO logs: new part ${day(0)}_${41 + i}_${41 + i}_0 on disk nvme (volume hot)` },
    },
    {
      hops: ['dash', 'server', 'hot'],
      color: 'request',
      times: () => 1,
      tag: 'last 24h',
      back: true,
      backColor: 'hit',
      backTag: 'rows',
      log: { node: 'dash', line: () => `SELECT count() FROM logs WHERE ts > now() - INTERVAL 1 DAY: 1 partition, disk nvme` },
    },
    {
      hops: ['hot', 'cold'],
      color: 'sync',
      times: (r) => (r.x > r.y ? 1 : 0),
      tag: (r) => `move ${day(r.y)}`,
      log: { node: 'cold', line: (r) => `TTL move: partition ${day(r.y)} (${GIB} GiB) nvme -> ceph, cold now ${r.value} GiB` },
    },
    {
      hops: ['dash', 'server', 'cold'],
      color: 'request',
      times: (r) => (r.x > r.y ? 1 : 0),
      tag: 'older days',
      back: true,
      backColor: 'hit',
      backTag: 'parts via S3',
      log: { node: 'server', line: (r) => `SELECT ... last ${r.x} days: ${Math.min(r.x, r.y)} partitions on nvme, ${Math.max(0, r.x - r.y)} on ceph (S3 GET)` },
    },
    {
      hops: ['server', 'cold'],
      color: 'miss',
      times: (r) => (r.x > r.y ? 1 : 0),
      tag: (r) => `drop ${day(r.x)}`,
      log: { node: 'server', line: (r) => `TTL delete: dropped expired part ${day(r.x)}_1_48_3 from disk ceph (${GIB} GiB)` },
    },
    {
      hops: ['server', 'hot'],
      color: 'miss',
      times: (r) => (r.x > r.y ? 0 : 1),
      tag: (r) => `drop ${day(r.x)}`,
      log: { node: 'server', line: (r) => `TTL delete: dropped expired part ${day(r.x)}_1_48_3 from disk nvme before it moved (${GIB} GiB)` },
    },
    {
      hops: ['dash', 'server'],
      color: 'request',
      times: () => 1,
      tag: 'day -30',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
      log: { node: 'dash', line: (r) => `SELECT ... WHERE toDate(ts) = '${day(30)}': 0 rows (retention ${r.x} days)`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'shippers', label: 'GiB a day', value: () => GIB },
    { node: 'dash', label: 'Days kept', value: (r) => r.x },
    { node: 'server', label: 'Total GiB', value: (r) => GIB * r.x },
    { node: 'hot', label: 'Hot GiB', value: (r) => GIB * Math.min(r.x, r.y) },
    { node: 'cold', label: 'Archived GiB', value: (r) => r.value },
  ],
  config: {
    node: 'server',
    path: 'logs table (ClickHouse)',
    text: (r) => [
      `CREATE TABLE logs (ts DateTime, service String, msg String)`,
      `ENGINE = MergeTree`,
      `PARTITION BY toDate(ts)`,
      `ORDER BY (service, ts)`,
      `TTL ts + INTERVAL ${r.y} DAY TO VOLUME 'cold',`,
      `    ts + INTERVAL ${r.x} DAY DELETE`,
      `SETTINGS storage_policy = 'tiered', ttl_only_drop_parts = 1;`,
      `-- hot: ${GIB} x ${Math.min(r.x, r.y)} = ${GIB * Math.min(r.x, r.y)} GiB, cold: ${GIB} x ${Math.max(0, r.x - r.y)} = ${r.value} GiB`,
    ].join('\n'),
  },
}

export default story
