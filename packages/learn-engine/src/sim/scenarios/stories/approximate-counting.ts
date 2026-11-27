import type { Story } from '../systemDesignStories'
import { sketchUpdates } from '../systemDesignMath'

// Valkey HyperLogLog: the web app runs PFADD visits:2026-11-24 u:<id> on every page view, and each visitor views three
// pages in a row, so x views come from ceil(x / 3) visitors. The sketch has y registers (Valkey's own keys have 16,384)
// and uses sketchOccupancy's hash: a view whose register grows answers 1, any other answers 0. The dashboard's
// PFCOUNT is linear counting, round(y ln(y / empty)); every night PFMERGE folds the day into the week.
// Same numbers as the lesson text (tools/rollout/approximate-counting.py, tools/rollout/sketch.py).
const DAY = 'visits:2026-11-24'
const estimate = (r: { y: number; value: number }) => Math.round(r.y * Math.log(r.y / (r.y - r.value)))
const grew = (r: { x: number; y: number }) => sketchUpdates(r.x, r.y).filter((u) => u.changed)
const same = (r: { x: number; y: number }) => sketchUpdates(r.x, r.y).filter((u) => !u.changed)

const story: Story = {
  flows: [
    {
      hops: ['visitors', 'web', 'valkey'],
      color: 'request',
      times: (r) => grew(r).length,
      tag: (r, i) => `u:${grew(r)[i]?.visitor}`,
      back: true,
      backColor: 'hit',
      backTag: '1',
      log: { node: 'valkey', line: (r, i) => { const u = grew(r)[i]; return `PFADD ${DAY} u:${u?.visitor} -> (integer) 1   # register ${u?.register} now rank ${u?.rank}` } },
    },
    {
      hops: ['visitors', 'web', 'valkey'],
      color: 'request',
      times: (r) => same(r).length,
      tag: (r, i) => `u:${same(r)[i]?.visitor}`,
      back: true,
      backColor: 'miss',
      backTag: '0',
      log: { node: 'web', line: (r, i) => { const u = same(r)[i]; return `PFADD ${DAY} u:${u?.visitor} -> (integer) 0   # register ${u?.register} already holds rank ${u?.rank} or more` } },
    },
    {
      hops: ['dash', 'valkey'],
      color: 'request',
      times: () => 1,
      tag: 'PFCOUNT',
      back: true,
      backColor: 'hit',
      backTag: (r) => `${estimate(r)}`,
      log: { node: 'dash', line: (r) => `PFCOUNT ${DAY} -> (integer) ${estimate(r)}   # ${r.value} of ${r.y} registers used, true visitors ${Math.ceil(r.x / 3)}` },
    },
    {
      hops: ['valkey', 'week'],
      color: 'sync',
      times: () => 1,
      tag: 'PFMERGE',
      log: { node: 'week', line: () => `PFMERGE visits:2026-w48 visits:2026-11-18 ... ${DAY} -> OK (max rank per register)` },
    },
  ],
  readings: [
    { node: 'visitors', label: 'True count', value: (r) => Math.ceil(r.x / 3) },
    { node: 'web', label: 'Page views', value: (r) => r.x },
    { node: 'valkey', label: 'Occupied registers', value: (r) => r.value },
    { node: 'dash', label: 'Estimate', value: (r) => estimate(r) },
    { node: 'week', label: 'Days merged', value: () => 7 },
  ],
  config: {
    node: 'valkey',
    path: 'valkey-cli',
    text: (r) => [
      `> PFADD ${DAY} u:<id>        # on every page view`,
      `# ${r.x} views from ${Math.ceil(r.x / 3)} visitors, ${grew(r).length} answered 1`,
      `# this sketch: ${r.y} registers, ${r.value} in use`,
      `> PFCOUNT ${DAY}`,
      `(integer) ${estimate(r)}           # ${r.y} ln(${r.y} / ${r.y - r.value})`,
      `# a real key: 16384 registers, about 12 KB, 0.81% error`,
    ].join('\n'),
  },
}

export default story
