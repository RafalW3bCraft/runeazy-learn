import type { Params } from '../../types'
import type { Scenario, Stat } from '../types'
import { COLORS, every, p } from '../types'
import { postgresReading } from './postgres'
import { MANAGED_CACHE_TOPICS, type ManagedCacheTopic } from './managedCacheTopics'

const result = (label: string, value: number, detail: string, trace: string[]) => ({ label, value, detail, trace, available: true })

export function migratingSlot(moved: number) {
  const keys = ['{tenant-a}:one', '{tenant-a}:two', '{tenant-a}:three']
  return keys.map((key, index) => ({ key, owner: index < moved ? 'destination' : 'source', redirect: index < moved ? moved === keys.length ? 'MOVED' : 'ASK' : 'none' }))
}
export function managedCacheReading(topic: ManagedCacheTopic, params: Params) {
  switch (MANAGED_CACHE_TOPICS[topic]) {
    case 'provision': return { ...postgresReading('pg-cloud-provisioning-on-demand', params), available: true }
    case 'tenant': return { ...postgresReading('pg-cloud-multi-tenancy', params), available: true }
    case 'upgrade': return { ...postgresReading('pg-cloud-upgrades-without-downtime', params), available: true }
    case 'protections': return { ...postgresReading('pg-cloud-encryption-and-network-isolation', params), available: true }
    case 'labs': return { ...postgresReading('pg-cloud-labs-on-demand', params), available: true }
    case 'settings': {
      const key = p(params, 'unsafe', false) ? 'dir' : 'maxmemory-policy'
      const allowed = !p(params, 'guard', true) || ['maxmemory-policy'].includes(key)
      return result('Accepted changes', Number(allowed), allowed ? `Accepted ${key}` : `Rejected reserved ${key}`, [`customer requests ${key}`, `allowlist enforced=${p(params, 'guard', true)}`, `apply=${allowed}`])
    }
    case 'sentinel': {
      const votes = p(params, 'votes', 3)
      const down = votes >= 2
      const elected = votes >= 3
      const eligible = p(params, 'eligible', true)
      return result('Promoted replicas', Number(down && elected && eligible), elected ? eligible ? 'Majority and eligible replica' : 'No eligible replica' : down ? 'Down quorum; no majority' : 'No down-detection quorum', [`Sentinels=5; down quorum=2; election majority=3`, `reachable agreeing monitors=${votes}`, `objective down=${down}`, `majority authorization=${elected}`, `eligible replica=${eligible}`])
    }
    case 'reshard': {
      const keys = migratingSlot(p(params, 'moved', 0))
      return result('Keys still at source', keys.filter((key) => key.owner === 'source').length, keys.every((key) => key.owner === 'destination') ? 'New slot owner published' : 'Slot migration in progress', keys.map((key) => `${key.key}: ${key.owner}; stale client redirect=${key.redirect}`))
    }
    case 'backup': {
      const valid = p(params, 'valid', true)
      const snapshot = p(params, 'snapshot', 4)
      return result('Restored records', valid ? snapshot : 0, valid ? `${6 - snapshot} later writes absent` : 'Restore validation failed', ['live example contains records 1..6', `snapshot prefix=1..${snapshot}`, `validation=${valid}`, valid ? `restored ${snapshot} records; validate before publishing` : 'do not publish restore endpoint'])
    }
    case 'memory': {
      const limit = p(params, 'limit', 64)
      const peak = p(params, 'data', 48) + 8 + p(params, 'dirty', 20)
      return result('Peak budget excess MiB', Math.max(0, peak - limit), `Peak ${peak} / limit ${limit} MiB`, [`counted cache memory=${p(params, 'data', 48)} MiB`, 'other overhead=8 MiB', `fork copy-on-write=${p(params, 'dirty', 20)} MiB`, `peak=${peak} MiB; limit=${limit} MiB`])
    }
    case 'noisy': {
      const isolated = p(params, 'isolate', false)
      const wait = isolated ? 0 : p(params, 'slow', 20)
      return result('Fast command wait ms', wait, isolated ? 'Independent execution budget' : 'Blocked behind slow command', ['fast request arrives after slow command starts', `slow command runtime=${p(params, 'slow', 20)} ms`, `independent execution=${isolated}`, `fast queue wait=${wait} ms`])
    }
    case 'monitor': {
      const hits = p(params, 'hits', 8)
      const misses = p(params, 'misses', 2)
      const observed = hits + misses
      return { ...result('Cache hit percent', observed ? hits / observed * 100 : 0, observed ? `${hits} hits / ${observed} lookups` : 'No samples: rate unavailable', [`hits=${hits}`, `misses=${misses}`, `observed total=${observed}`]), available: observed > 0 }
    }
    case 'billing': {
      const memory = p(params, 'memory', 64)
      const hours = p(params, 'hours', 4)
      return result('Memory MiB-hours', memory * hours, 'Usage quantity; no price', Array.from({ length: hours }, (_, index) => `interval ${index + 1}: add ${memory} MiB-hours; total=${(index + 1) * memory}`))
    }
  }
}
interface State { signature: string; timer: { t: number }; cursor: number }
export function managedCacheScenario(topic: ManagedCacheTopic): Scenario<State> {
  return {
    init: () => ({ signature: '', timer: { t: 0 }, cursor: 0 }),
    tick(state, ctx, dt) {
      const signature = JSON.stringify(ctx.params)
      if (signature !== state.signature) { state.signature = signature; state.timer.t = 0; state.cursor = 0 }
      const observation = managedCacheReading(topic, ctx.params)
      every(state.timer, ctx.traffic * 2, dt, () => {
        if (state.cursor >= observation.trace.length) return
        ctx.emit({ hops: ['client', 'control', ['a', 'b', 'c'][state.cursor % 3], 'result'], color: COLORS.request, tag: observation.trace[state.cursor].slice(0, 60) })
        state.cursor++
      })
    },
    stats(_state, ctx): Stat[] {
      const observation = managedCacheReading(topic, ctx.params)
      return [
        { node: 'result', label: observation.label, value: observation.available ? String(observation.value) : 'No samples', ...(observation.available ? { num: observation.value } : {}) },
        { node: 'control', label: 'Example state', value: observation.detail },
        { node: 'client', label: 'Recorded decisions', value: String(observation.trace.length), num: observation.trace.length },
      ]
    },
    config(_state, ctx) {
      const observation = managedCacheReading(topic, ctx.params)
      return [{ node: 'control', path: '/example/managed-cache-trace.txt', text: `Teaching example, not a running cache server\n${observation.trace.join('\n')}\n${observation.label}=${observation.available ? observation.value : 'unavailable'}` }]
    },
  }
}
