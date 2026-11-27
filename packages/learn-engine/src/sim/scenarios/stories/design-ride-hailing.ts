import type { Story } from '../systemDesignStories'

// Riders ask for a trip; the dispatcher reads nearby drivers from a geo index that drivers keep fresh through a
// location stream; each match is claimed once in the trips database, and riders without a free driver wait.
const story: Story = {
  flows: [
    {
      hops: ['drivers', 'stream', 'geo'],
      color: 'sync',
      times: (r) => r.y,
      tag: (_r, i) => `driver ${i + 1}: lat, lng`,
      log: { node: 'geo', line: (_r, i) => `SADD free:cell:8a2a1072b59 driver:${i + 1}   # latest fix just now` },
    },
    {
      hops: ['rider', 'dispatch', 'geo'],
      color: 'request',
      times: (r) => r.x,
      tag: (_r, i) => `rider ${i + 1}: request trip`,
      back: true,
      backTag: 'nearby drivers',
    },
    {
      hops: ['dispatch', 'trips'],
      color: 'request',
      times: (r) => r.x - r.value,
      tag: (_r, i) => `claim driver ${i + 1}`,
      back: true,
      backColor: 'hit',
      backTag: 'trip created',
      log: { node: 'trips', line: (_r, i) => `UPDATE drivers SET trip_id = ${1000 + i} WHERE id = ${i + 1} AND trip_id IS NULL; -- 1 row` },
    },
    {
      hops: ['rider', 'dispatch'],
      color: 'miss',
      times: (r) => r.value,
      tag: 'no free driver',
      back: true,
      backColor: 'miss',
      backTag: 'waiting',
      log: { node: 'dispatch', line: (r) => `no eligible driver in cell 8a2a1072b59: ${r.value} riders waiting`, tone: 'warn' },
    },
  ],
  readings: [
    { node: 'rider', label: 'Riders asking', value: (r) => r.x },
    { node: 'drivers', label: 'Free drivers', value: (r) => r.y },
    { node: 'trips', label: 'Trips matched', value: (r) => r.x - r.value },
    { node: 'dispatch', label: 'Riders still waiting', value: (r) => r.value },
  ],
  config: {
    node: 'dispatch',
    path: '/etc/dispatch/matching.yaml',
    text: (r) => [`search_ring: 1          # this H3 cell and its neighbours`, `riders_in_area: ${r.x}`, `free_drivers: ${r.y}`, `claim: UPDATE ... WHERE trip_id IS NULL   # one trip per driver`, `riders_waiting: ${r.value}`].join('\n'),
  },
}

export default story
