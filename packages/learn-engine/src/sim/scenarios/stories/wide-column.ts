import type { Story } from '../systemDesignStories'

// Apache Cassandra holding sensor readings in iot.readings, PRIMARY KEY ((sensor_id, bucket), ts). The ingest service
// writes x readings an hour per sensor at QUORUM; the bucket is the start of the y-hour bucket holding the reading, so
// rows per partition = x * y. The coordinator sends each write to the 3 replicas of the partition's Murmur3 token
// (nodes 3, 4 and 5 for ('s-17', '2026-11-24T08') on a 6-node ring) and answers after 2. The dashboard reads one
// bucket (one data request plus one digest at QUORUM) and a 24-hour panel of ceil(24 / y) partitions; a query on
// value alone names no partition and is refused. Same numbers as the lesson text (tools/rollout/wide-column.py).
const bucket = (y: number) => `2026-11-24T${String(Math.floor(10 / y) * y).padStart(2, '0')}`
const perDay = (y: number) => Math.ceil(24 / y)

const story: Story = {
  flows: [
    {
      hops: ['app', 'coord', 'n3'],
      color: 'request',
      times: () => 2,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
      log: { node: 'coord', line: (r, i) => `INSERT INTO iot.readings (sensor_id, bucket, ts, value) VALUES ('s-17', '${bucket(r.y)}', '2026-11-24 10:3${i}:00', 71.${4 + i}) CL=QUORUM -> 2/3 acks` },
    },
    {
      hops: ['coord', 'n4'],
      color: 'sync',
      times: () => 2,
      tag: 'mutation',
      back: true,
      backColor: 'hit',
      backTag: 'ack',
    },
    {
      hops: ['coord', 'n5'],
      color: 'sync',
      times: () => 2,
      tag: 'mutation',
    },
    {
      hops: ['dash', 'coord', 'n3'],
      color: 'request',
      times: () => 1,
      tag: (r) => `bucket T${bucket(r.y).slice(-2)}`,
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.value} rows`,
      log: { node: 'n3', line: (r) => `SELECT ts, value FROM iot.readings WHERE sensor_id='s-17' AND bucket='${bucket(r.y)}' -> 1 partition, ${r.value} rows (CL=QUORUM: data from node 3, digest from node 4)` },
    },
    {
      hops: ['coord', 'n4'],
      color: 'sync',
      times: () => 1,
      tag: 'digest',
      back: true,
      backColor: 'hit',
      backTag: 'match',
    },
    {
      hops: ['dash', 'coord', 'n5'],
      color: 'request',
      times: () => 1,
      tag: (r) => `${perDay(r.y)} buckets`,
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x * 24} rows`,
      log: { node: 'dash', line: (r) => `panel last 24h: ${perDay(r.y)} partitions (one per ${r.y}h bucket) x ${r.value} rows = ${r.x * 24} rows` },
    },
    {
      hops: ['dash', 'coord'],
      color: 'miss',
      times: () => 1,
      tag: 'value > 90',
      dropAt: 1,
      dropTag: 'Invalid',
      log: { node: 'coord', line: () => `SELECT * FROM iot.readings WHERE value > 90 -> InvalidRequest: code=2200 Cannot execute this query as it might involve data filtering ... use ALLOW FILTERING`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'app', label: 'Points per hour', value: (r) => r.x },
    { node: 'dash', label: 'Partitions read', value: (r) => perDay(r.y) },
    { node: 'coord', label: 'Acks needed', value: () => 2 },
    { node: 'n3', label: 'Rows per partition', value: (r) => r.value },
    { node: 'n4', label: 'Rows per day', value: (r) => r.x * 24 },
    { node: 'n5', label: 'Replicas', value: () => 3 },
  ],
  config: {
    node: 'coord',
    path: '/etc/cassandra/schema.cql',
    text: (r) => [
      `CREATE KEYSPACE iot WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 3};`,
      `CREATE TABLE iot.readings (`,
      `  sensor_id text, bucket text, ts timestamp, value double,`,
      `  PRIMARY KEY ((sensor_id, bucket), ts)`,
      `) WITH CLUSTERING ORDER BY (ts DESC);`,
      `-- ${r.y}h buckets: now in '${bucket(r.y)}'`,
      `-- ${r.x} points/h x ${r.y} h = ${r.value} rows per partition`,
      `-- writes at QUORUM: 2 of 3 replicas`,
    ].join('\n'),
  },
}

export default story
