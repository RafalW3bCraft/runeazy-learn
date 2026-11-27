import type { Story } from '../systemDesignStories'

// LMAX-style exchange: a buy limit order for x ACME at $y arrives through the FIX gateway, is journalled and
// replicated to the hot standby, then the single-threaded matching engine takes the asks (2 at $10, 3 at $11, 4 at
// $12) cheapest first while they are within the limit. Each level touched is one trade, reported to the client and
// published on market data; what does not fill rests as a bid at $y. Same numbers as the lesson text
// (tools/rollout/design-stock-exchange.py).
const ASKS: [number, number, string][] = [[10, 2, 'o-17'], [11, 3, 'o-21'], [12, 4, 'o-24']]

function fills(r: { x: number; y: number }) {
  const out: [number, number, string][] = []
  let left = r.x
  for (const [price, qty, id] of ASKS) {
    if (price > r.y || left === 0) break
    const q = Math.min(left, qty)
    out.push([q, price, id])
    left -= q
  }
  return out
}
const filled = (r: { x: number; y: number }) => fills(r).reduce((s, [q]) => s + q, 0)
const resting = (r: { x: number; y: number }) => r.x - filled(r)
const avg = (r: { x: number; y: number }) => {
  const f = filled(r)
  return f ? Math.round((fills(r).reduce((s, [q, p]) => s + q * p, 0) / f) * 100) / 100 : 0
}

const story: Story = {
  flows: [
    {
      hops: ['trader', 'gateway', 'engine'],
      color: 'request',
      times: () => 1,
      tag: (r) => `BUY ${r.x} @ ${r.y}`,
      log: { node: 'gateway', line: (r) => `8=FIX.4.4|35=D|11=c-881|55=ACME|54=1|38=${r.x}|40=2|44=${r.y}.00 -> seq 1044` },
    },
    {
      hops: ['engine', 'journal'],
      color: 'sync',
      times: () => 1,
      tag: 'seq 1044',
      back: true,
      backColor: 'hit',
      backTag: 'on disk',
      log: { node: 'journal', line: () => `journaller: seq 1044 written (batch 1040-1044, fsync)` },
    },
    {
      hops: ['engine', 'standby'],
      color: 'sync',
      times: () => 1,
      tag: 'seq 1044',
      back: true,
      backColor: 'hit',
      backTag: 'applied',
      log: { node: 'standby', line: () => `replica: seq 1044 received and applied, lag 0` },
    },
    {
      // One trade per price level the order reaches.
      hops: ['engine', 'gateway', 'trader'],
      color: 'hit',
      times: (r) => fills(r).length,
      tag: (r, i) => `fill ${fills(r)[i]?.[0]} @ ${fills(r)[i]?.[1]}`,
      log: { node: 'engine', line: (r, i) => { const [q, p, id] = fills(r)[i] ?? [0, 0, '']; return `TRADE ACME ${q} @ ${p}.00 buy=c-881 sell=${id} seq=1044` } },
    },
    {
      hops: ['engine', 'feed'],
      color: 'sync',
      times: (r) => fills(r).length,
      tag: (r, i) => `trade ${fills(r)[i]?.[0]} @ ${fills(r)[i]?.[1]}`,
    },
    {
      // What does not fill rests on the book as the new bid.
      hops: ['engine', 'feed'],
      color: 'miss',
      times: (r) => (resting(r) > 0 ? 1 : 0),
      tag: (r) => `bid ${resting(r)} @ ${r.y}`,
      log: { node: 'engine', line: (r) => `BOOK ACME bid ${resting(r)} @ ${r.y}.00 rests (order c-881, time priority 1044)` },
    },
  ],
  readings: [
    { node: 'trader', label: 'Average price', value: avg },
    { node: 'gateway', label: 'Shares resting', value: resting },
    { node: 'engine', label: 'Shares filled', value: (r) => r.value },
    { node: 'feed', label: 'Trades', value: (r) => fills(r).length },
    { node: 'journal', label: 'Last sequence', value: () => 1044 },
    { node: 'standby', label: 'Replica lag', value: () => 0 },
  ],
  config: {
    node: 'engine',
    path: 'ACME order book',
    text: (r) => [
      `asks (best first):`,
      ...ASKS.map(([p, q, id]) => `  ${p}.00  ${q}  ${id}${p <= r.y ? '   in reach' : ''}`),
      `incoming: BUY ${r.x} @ ${r.y}.00  ->  ${filled(r)} filled, ${resting(r)} resting`,
    ].join('\n'),
  },
}

export default story
