import type { Story } from '../systemDesignStories'

// Vitess: the commerce keyspace is sharded by customer_id with the hash vindex across x shards, and the order service
// looks customers up by email. With the lookup vindex off (y = 0) VTGate scatters the query to all x shards: the home
// shard of customer 4217 (keyspace_id 551de109551cfcdb, key range 40-60 at 8 shards) returns the row and the other
// x - 1 return nothing, drawn on the first and last shards. With a consistent_lookup_unique vindex on (y = 1) VTGate
// reads the lookup row first and asks the home shard only; every insert then writes the lookup row as well.
// Same numbers as the lesson text (tools/rollout/distributed-indexes.py).
const KSID_BYTE = 0x55
const shardName = (x: number) => {
  if (x === 1) return '-'
  const b = Array.from({ length: x - 1 }, (_, i) => Math.floor((256 * (i + 1)) / x))
  const i = b.filter((v) => v <= KSID_BYTE).length
  const hex = (v: number) => v.toString(16).padStart(2, '0')
  return i === 0 ? `-${hex(b[0])}` : i === b.length ? `${hex(b[i - 1])}-` : `${hex(b[i - 1])}-${hex(b[i])}`
}
const others = (r: { x: number; y: number }) => (r.y ? 0 : r.x - 1)

const story: Story = {
  flows: [
    {
      hops: ['app', 'vtgate', 'home'],
      color: 'request',
      times: () => 1,
      tag: 'by email',
      back: true,
      backColor: 'hit',
      backTag: '1 row',
      log: {
        node: 'vtgate',
        line: (r) => r.y
          ? `select * from customer where email = 'ana@shop.io' -> EqualUnique via customer_email_idx: keyspace_id 551de109551cfcdb, shard commerce/${shardName(r.x)}, 1 row`
          : `select * from customer where email = 'ana@shop.io' -> Scatter: ${r.x} shards, 1 row (commerce/${shardName(r.x)}), ${r.x - 1} empty`,
      },
    },
    {
      hops: ['vtgate', 'lookup'],
      color: 'sync',
      times: (r) => (r.y ? 1 : 0),
      tag: 'email?',
      back: true,
      backColor: 'hit',
      backTag: '551de109',
      log: { node: 'lookup', line: () => `select email, keyspace_id from customer_email_idx where email in ('ana@shop.io') -> 551de109551cfcdb` },
    },
    {
      hops: ['vtgate', 's1'],
      color: 'request',
      times: (r) => Math.ceil(others(r) / 2),
      tag: 'scatter',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
    },
    {
      hops: ['vtgate', 'sn'],
      color: 'request',
      times: (r) => Math.floor(others(r) / 2),
      tag: 'scatter',
      back: true,
      backColor: 'miss',
      backTag: '0 rows',
    },
    {
      hops: ['app', 'vtgate', 'home'],
      color: 'request',
      times: () => 1,
      tag: 'INSERT',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
      log: { node: 'home', line: (r) => `insert into customer(customer_id, email) values (4231, 'eve@shop.io')${r.y ? ' -> lookup row committed first (pre), then customer row' : ' -> 1 row, local idx_email updated in the same transaction'}` },
    },
    {
      hops: ['vtgate', 'lookup'],
      color: 'sync',
      times: (r) => (r.y ? 1 : 0),
      tag: 'lookup row',
      back: true,
      backColor: 'hit',
      backTag: 'ok',
    },
  ],
  readings: [
    { node: 'app', label: 'Writes per insert', value: (r) => (r.y ? 2 : 1) },
    { node: 'vtgate', label: 'Shards queried', value: (r) => r.value },
    { node: 'lookup', label: 'Lookups', value: (r) => (r.y ? 1 : 0) },
    { node: 's1', label: 'Empty answers', value: (r) => others(r) },
    { node: 'home', label: 'Rows found', value: () => 1 },
    { node: 'sn', label: 'Shard count', value: (r) => r.x },
  ],
  config: {
    node: 'vtgate',
    path: 'vschema/commerce.json',
    text: (r) => [
      `{`,
      `  "sharded": true,`,
      `  "vindexes": {`,
      `    "hash": {"type": "hash"}${r.y ? ',' : ''}`,
      ...(r.y ? [`    "customer_email_idx": {"type": "consistent_lookup_unique",`, `      "params": {"table": "lookup.customer_email_idx", "from": "email", "to": "keyspace_id"},`, `      "owner": "customer"}`] : []),
      `  },`,
      `  "tables": {"customer": {"column_vindexes": [`,
      `    {"column": "customer_id", "name": "hash"}${r.y ? ',' : ''}`,
      ...(r.y ? [`    {"column": "email", "name": "customer_email_idx"}`] : []),
      `  ]}}`,
      `}`,
      `// ${r.x} shards; by email: ${r.y ? '1 lookup + 1 shard' : `Scatter to ${r.x} shards`}`,
    ].join('\n'),
  },
}

export default story
