import type { Story } from '../systemDesignStories'

// Dropbox-style block sync. Ann's laptop saves plan.key: x blocks of 4 MiB, y of them edited. The client commits the
// blocklist; the metadata server answers need_blocks with the min(x, y) hashes it lacks (or commits at once when there
// are none); the client uploads those blocks, commits again and revision 43 is appended to the journal. The phone's
// long poll returns and it downloads the same blocks. Same numbers as the lesson text (tools/rollout/design-file-sync.py).
const MIB = 4
const ORDER = [2, 7, 11, 4, 9, 1, 12, 5, 10, 3, 8, 6, 13, 14, 15, 16]
const changed = (r: { x: number; value: number }) => ORDER.filter((k) => k <= r.x).slice(0, r.value).sort((a, b) => a - b)
const block = (r: { x: number; value: number }, i: number) => `b${String(changed(r)[i] ?? 1).padStart(2, '0')}`

const story: Story = {
  flows: [
    {
      // First commit: a question, answered with the gaps. Nothing is written to the journal.
      hops: ['laptop', 'meta'],
      color: 'request',
      times: (r) => (r.value > 0 ? 1 : 0),
      tag: (r) => `commit ${r.x} hashes`,
      back: true,
      backColor: 'miss',
      backTag: (r) => `need ${r.value}`,
      log: { node: 'meta', line: (r) => `commit ns=7 /plan.key parent_rev=42 blocks=${r.x} -> need_blocks=${r.value}`, tone: 'warn' },
    },
    {
      hops: ['laptop', 'blocks'],
      color: 'request',
      times: (r) => r.value,
      tag: (r, i) => `PUT ${block(r, i)}`,
      back: true,
      backColor: 'hit',
      backTag: 'stored',
      log: { node: 'blocks', line: (r, i) => `PUT /block/sha256:${block(r, i)}' 4194304 bytes 200` },
    },
    {
      // The commit that succeeds: every hash is stored now (or was all along).
      hops: ['laptop', 'meta'],
      color: 'request',
      times: () => 1,
      tag: 'commit',
      back: true,
      backColor: 'hit',
      backTag: 'rev 43',
      log: { node: 'meta', line: (r) => `commit ns=7 /plan.key parent_rev=42 blocks=${r.x} -> ok rev=43 (${r.x - r.value} reused)` },
    },
    {
      hops: ['meta', 'journal'],
      color: 'sync',
      times: () => 1,
      tag: 'INSERT rev 43',
      log: { node: 'journal', line: (r) => `INSERT INTO file_journal (ns, path, rev, blocks) VALUES (7, '/plan.key', 43, ${r.x}); -- 1 row` },
    },
    {
      hops: ['meta', 'phone'],
      color: 'sync',
      times: () => 1,
      tag: 'changed',
      log: { node: 'phone', line: (r) => `longpoll changes=true; list cursor -> rev 43; download ${r.value}, reuse ${r.x - r.value}` },
    },
    {
      hops: ['phone', 'blocks'],
      color: 'request',
      times: (r) => r.value,
      tag: (r, i) => `GET ${block(r, i)}`,
      back: true,
      backColor: 'hit',
      backTag: '4 MiB',
    },
  ],
  readings: [
    { node: 'laptop', label: 'MiB uploaded', value: (r) => r.value * MIB },
    { node: 'meta', label: 'Blocks uploaded', value: (r) => r.value },
    { node: 'blocks', label: 'Blocks reused', value: (r) => r.x - r.value },
    { node: 'phone', label: 'Blocks downloaded', value: (r) => r.value },
    { node: 'journal', label: 'Revision', value: () => 43 },
  ],
  config: {
    node: 'laptop',
    path: 'plan.key blocklist',
    text: (r) => [
      `size: ${r.x * MIB} MiB   block: 4194304 bytes   blocks: ${r.x}`,
      `hash: sha256 per block`,
      `edited: ${changed(r).map((k) => `b${String(k).padStart(2, '0')}`).join(', ') || 'none'}`,
      `parent_rev: 42`,
      `upload: ${r.value} blocks, ${r.value * MIB} MiB; reuse ${r.x - r.value}`,
    ].join('\n'),
  },
}

export default story
