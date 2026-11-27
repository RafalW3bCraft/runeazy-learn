import type { Story } from '../systemDesignStories'

// Yjs over two Hocuspocus servers sharing updates through Redis. The document starts as "Plan:" (5 characters, Ann's
// clocks 0 to 4). Ann (client 1874, on server 1) types x letters after ":"; Bo (client 3021) types y letters at the
// same place while offline, then reconnects to server 2: his state vector gets one SyncStep2 with Ann's x items, and
// his y items travel back through Redis to Ann. Lower client ID first, runs never interleave, so every copy reads
// "Plan:" + Ann's run + Bo's run, 5 + x + y characters. Same numbers as tools/rollout/design-collab-editing.py.
const START = 'Plan:'
const ANN = 1874
const BO = 3021
const A = 'ABCDEF'
const B = 'uvwxyz'
const merged = (r: { x: number; y: number }) => START + A.slice(0, r.x) + B.slice(0, r.y)

const story: Story = {
  flows: [
    {
      hops: ['ann', 'sync1'],
      color: 'request',
      times: (r) => r.x,
      tag: (_r, i) => `insert "${A[i]}"`,
      log: { node: 'sync1', line: (_r, i) => `update doc=plan from ann: insert "${A[i]}" id=${ANN}:${5 + i} origin="${i ? A[i - 1] : ':'}"` },
    },
    {
      hops: ['sync1', 'redis', 'sync2'],
      color: 'sync',
      times: (r) => r.x,
      tag: 'PUBLISH',
      log: { node: 'redis', line: (_r, i) => `PUBLISH hocuspocus:plan <update ${ANN}:${5 + i}> (integer) 1` },
    },
    {
      // Bo reconnects: his state vector out, only the items he lacks back.
      hops: ['bo', 'sync2'],
      color: 'sync',
      times: () => 1,
      tag: 'SyncStep1',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${r.x} items`,
      log: { node: 'sync2', line: (r) => `sync doc=plan bo sv={${ANN}:5, ${BO}:${r.y}} -> SyncStep2 ${r.x} items (${ANN}:5..${4 + r.x})` },
    },
    {
      // Bo's offline letters: to server 2, through Redis to server 1, then to Ann, who merges them after her run.
      hops: ['bo', 'sync2', 'redis', 'sync1', 'ann'],
      color: 'miss',
      times: (r) => (r.y > 0 ? 1 : 0),
      tag: (r) => `"${B.slice(0, r.y)}"`,
      log: { node: 'ann', line: (r) => `apply ${r.y} items from ${BO}: ${ANN} < ${BO}, runs kept whole -> "${merged(r)}"` },
    },
    {
      hops: ['sync1', 'docs'],
      color: 'sync',
      times: () => 1,
      tag: 'store state',
      log: { node: 'docs', line: (r) => `lock hocuspocus:plan; UPDATE documents SET state = $1 WHERE name = 'plan' -- ${5 + r.x + r.y} chars, 1 row` },
    },
  ],
  readings: [
    { node: 'ann', label: 'Copy at Ann', value: (r) => r.value },
    { node: 'sync1', label: 'Doc length', value: (r) => r.value },
    { node: 'sync2', label: 'Items Bo lacked', value: (r) => r.x },
    { node: 'bo', label: 'Copy at Bo', value: (r) => r.value },
    { node: 'redis', label: 'Published', value: (r) => r.x },
  ],
  config: {
    node: 'sync1',
    path: 'document "plan" (both copies)',
    text: (r) => [
      `text: "${merged(r)}"   (${r.value} chars)`,
      `ann ${ANN}: clocks 0..${4 + r.x}   bo ${BO}: clocks ${r.y ? `0..${r.y - 1}` : 'none'}`,
      `state vector: {${ANN}: ${5 + r.x}, ${BO}: ${r.y}}`,
      `tie-break: lower client ID first (${ANN} < ${BO})`,
      `store: debounce 2000 ms, maxDebounce 10000 ms`,
    ].join('\n'),
  },
}

export default story
