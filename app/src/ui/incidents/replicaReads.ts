import type { Comparison } from './checkoutPolicies'

export const walStages = ['Sent', 'Written', 'Flushed', 'Replayed'] as const
export const walChecks = [
  { label: 'Delivery to standby write', next: 'Check the age of the standby report, then compare sender, network and receiver activity.' },
  { label: 'Standby write to durable flush', next: 'Check standby storage latency and WAL flush activity.' },
  { label: 'Durable flush to replay', next: 'Check for paused replay, recovery conflicts and resource pressure on the standby.' },
] as const

// Offsets in MiB on one timeline. Each pair is sampled from the same WAL sender.
export const walSamples = [
  { name: 'Standby A', first: [20, 20, 20, 16], last: [28, 28, 28, 20] },
  { name: 'Standby B', first: [20, 16, 16, 16], last: [28, 20, 20, 20] },
  { name: 'Standby C', first: [20, 20, 16, 16], last: [28, 28, 20, 20] },
]
export function walGap(sample: number[], boundary: number) {
  return sample[boundary] - sample[boundary + 1]
}
export function fixtureLsn(mib: number) {
  return '0/' + (mib * 1024 * 1024).toString(16).toUpperCase()
}

export const replicaReplies = [
  { id: 'C', at: 10, version: 11, acknowledged: false },
  { id: 'B', at: 20, version: 12, acknowledged: true },
  { id: 'A', at: 30, version: 12, acknowledged: true },
] as const
export type ReplicaId = typeof replicaReplies[number]['id']
export function quorumRead(required: number, onTime: ReplicaId[]) {
  const used = replicaReplies.filter((replica) => onTime.includes(replica.id)).slice(0, required)
  const complete = used.length === required
  return {
    used,
    version: complete ? Math.max(...used.map((r) => r.version)) : null,
    observedOverlap: used.filter((r) => r.acknowledged).length,
    minimumOverlap: Math.max(0, required + 2 - replicaReplies.length),
  }
}

export const sessionComparison: Comparison = {
  brief: 'Alice changed the pickup bay from North (v7) to South (v12). Her confirmation must show the saved change or report that it is unavailable. Bob opens a fresh session and should still get a bay when the follower can answer.',
  cases: ['Both reads start after the write succeeds. The follower stays at v7 through the deadline. Alice carries a minimum version of 12. Bob has no minimum.', 'Run the same two reads with the current leader reachable, then with it unreachable. The leader holds v12 and there are no other writes.'],
  control: 'Where should each read go?',
  options: ['Always use the follower', 'Always use the current leader', 'Use the follower if it meets the session minimum, otherwise try the leader'],
  columns: ['Leader', 'Alice’s confirmation', 'Bob’s fresh session'],
  run(option) {
    function read(minimum: number, reachable: boolean) {
      if (option === 0 || (option === 2 && 7 >= minimum)) return 'North · v7'
      return reachable ? 'South · v12' : 'Unavailable'
    }
    const rows = [true, false].map((reachable) => [reachable ? 'Reachable' : 'Unreachable', read(12, reachable), read(0, reachable)])
    return {
      rows,
      passed: rows[0][1] === 'South · v12' && rows[1][1] === 'Unavailable' && rows[1][2] === 'North · v7',
      reason: option === 0 ? 'Alice sees North even though her session just saved South. A successful response can still break read-your-writes.'
        : option === 1 ? 'When the leader is unreachable, Bob also loses service. His fresh session could use the reachable follower.'
        : 'Alice gets South or an explicit failure at the deadline. Bob can read North from the follower in both cases. A fresh session has no previous write to protect.',
    }
  },
}
