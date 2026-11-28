import { createElement } from 'react'
import { lessonExplainSpecs } from '@runeazy/learn-content/lessons'
import { PLAN150, systemDesignLessonId } from '../../lib/plan150'
import { CASE_TOPICS } from '../../lib/casebook'
import { KindView } from './kinds'
import { KIND_LABEL, type ExplainSpec } from '@runeazy/learn-content/lessons/explain/spec'
import type { Explainer } from './types'
import { HASH_MOD } from './visuals/HashMod'
import { HIT_RATE } from './visuals/HitRate'
import { LRU } from './visuals/Lru'
import { RAFT_ELECTION } from './visuals/RaftElection'
import { RAFT_LOG } from './visuals/RaftLog'
import { RING } from './visuals/Ring'
import { TOKEN_BUCKET } from './visuals/TokenBucket'

/** The explainers drawn by hand, picture by picture: they win over an explain.json entry for the same idea. */
const DRAWN: Record<string, Record<string, Explainer>> = {
  caching: { 'hit-rate': HIT_RATE, 'lru-eviction': LRU },
  sharding: { 'why-hash-n-hurts': HASH_MOD, 'consistent-hashing': RING },
  'rate-limiting': { 'token-bucket': TOKEN_BUCKET },
  'consensus-raft': { 'election-timeout': RAFT_ELECTION, 'appendentries-and-commit': RAFT_LOG },
}

/** Specs are populated when the selected lesson finishes loading. */
export const SPECS = lessonExplainSpecs

/** An explain.json entry as an explainer: its kind's renderer, its steps' captions. */
export function fromSpec(spec: ExplainSpec, singleView = false): Explainer {
  return {
    kind: KIND_LABEL[spec.kind] as Explainer['kind'],
    title: spec.title,
    singleView,
    steps: spec.steps.map((s) => s.say),
    View: ({ step }) => createElement(KindView, { spec, step, readable: true, singleView }),
  }
}

/** The explainers, by topic and idea id (lib/ideas.ts). An idea without one keeps the 3D scene. */
const singleViewModules = ['web', 'edge', 'door', 'servers', 'cache', 'data', 'queues', 'agree', 'run', 'whole']
const singleViewTopics = new Set(
  [...singleViewModules.flatMap(module => PLAN150[module]), ...CASE_TOPICS.filter(([, , module]) => singleViewModules.includes(module))]
    .map(([topic]) => systemDesignLessonId(topic)),
)
const prepared = new Map<string, { specs: ExplainSpec[] | undefined; views: Record<string, Explainer> }>()
function forTopic(topic: string) {
  const specs = SPECS[topic]
  const cached = prepared.get(topic)
  if (cached && cached.specs === specs) return cached.views
  const views = { ...Object.fromEntries((specs ?? []).map((spec) => [spec.idea, fromSpec(spec, singleViewTopics.has(topic))])), ...DRAWN[topic] }
  prepared.set(topic, { specs, views })
  return views
}
export const EXPLAINERS = new Proxy({} as Record<string, Record<string, Explainer>>, {
  get: (_target, topic) => typeof topic === 'string' ? forTopic(topic) : undefined,
  ownKeys: () => [...new Set([...Object.keys(SPECS), ...Object.keys(DRAWN)])],
  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
})

export const explainerFor = (topic: string | null | undefined, idea: string | undefined): Explainer | undefined => (topic && idea ? EXPLAINERS[topic]?.[idea] : undefined)
