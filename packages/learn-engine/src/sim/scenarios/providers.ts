import type { Params } from '../../types'
import type { Scenario, Stat } from '../types'
import { COLORS, every, p } from '../types'
import { computingScenario } from './computing'

import { providerReading, type ProviderTopic } from './providerModels'
export { PROVIDER_MODELS, PROVIDER_REBUILT, providerReading, type ProviderTopic } from './providerModels'

const ZONE_TOPICS = new Set<ProviderTopic>([
  'aws-regions-and-availability-zones',
  'gcp-regions-and-zones',
  'azure-regions-and-availability-zones',
])

const ZONE_REPLICAS = ['a', 'b', 'c', 'z4', 'z5', 'z6']

function regionalReplicas(params: Params) {
  const failed = p(params, 'y', 1)
  return ZONE_REPLICAS.slice(0, p(params, 'x', 3)).map((id, i) => ({
    id, zone: i + 1, healthy: i >= failed,
  }))
}

function regionScenario(topic: ProviderTopic): Scenario<{ timer: { t: number }; next: number }> {
  return {
    init: () => ({ timer: { t: 0 }, next: 0 }),
    tick(state, ctx, dt) {
      const healthy = regionalReplicas(ctx.params).filter((replica) => replica.healthy)
      every(state.timer, ctx.traffic, dt, () => {
        if (healthy.length === 0) return
        const replica = healthy[state.next % healthy.length]
        ctx.emit({ hops: ['client', 'result', replica.id], color: COLORS.request, back: true, backColor: COLORS.hit, tag: `Zone ${replica.zone}` })
        state.next++
      })
    },
    stats(_state, ctx): Stat[] {
      const reading = providerReading(topic, ctx.params)
      return [
        { node: 'result', label: reading.label, value: String(reading.value), num: reading.value },
        ...regionalReplicas(ctx.params).map(({ id, healthy }): Stat => ({
          node: id, label: 'Replica status', value: healthy ? 'Serving' : 'Zone down', tone: healthy ? 'good' : 'bad',
        })),
      ]
    },
    cutEdges(params) {
      return regionalReplicas(params).filter((replica) => !replica.healthy)
        .map(({ id }) => ['result', id])
    },
  }
}

export function providerScenario(topic: ProviderTopic) {
  if (ZONE_TOPICS.has(topic)) return regionScenario(topic)
  const animation = computingScenario('ai-gpus')
  return {
    ...animation,
    stats: (_state: unknown, ctx: { params: Params }) => {
      const reading = providerReading(topic, ctx.params)
      return [{ node: 'result', label: reading.label, value: String(Number(reading.value.toFixed(2))), num: reading.value }]
    },
  }
}
