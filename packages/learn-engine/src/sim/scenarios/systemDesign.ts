import type { Params } from '../../types'
import type { Scenario } from '../types'
import { COLORS, every } from '../types'
import { SYSTEM_DESIGN_MODELS, type SystemDesignTopic } from './systemDesignModels'
import { SYSTEM_DESIGN_STORIES, type Reading, type StoryFlow } from './systemDesignStories'

export function systemDesignReading(topic: SystemDesignTopic, params: Params) {
  const model = SYSTEM_DESIGN_MODELS[topic]
  const x = Number(params.x ?? model.x)
  const y = Number(params.y ?? model.y)
  return { x, y, value: model.calculate(x, y) }
}

interface State {
  timer: { t: number }
  signature: string
  cursor: number
  /** A story's trips for the current round, in the order they are sent. */
  queue: { flow: StoryFlow; i: number }[]
}

const text = (t: string | ((r: Reading, i: number) => string) | undefined, r: Reading, i: number) => (typeof t === 'function' ? t(r, i) : t)

/** One round of a story: every flow's trips, interleaved so the kinds of work mix as they would in a real system. */
function round(flows: StoryFlow[], r: Reading) {
  const lists = flows.map((flow) => Array.from({ length: Math.max(0, Math.round(flow.times(r))) }, (_, i) => ({ flow, i })))
  const out: { flow: StoryFlow; i: number }[] = []
  for (let k = 0; lists.some((l) => k < l.length); k++) for (const l of lists) if (k < l.length) out.push(l[k])
  return out
}

export function systemDesignScenario(topic: SystemDesignTopic): Scenario<State> {
  const model = SYSTEM_DESIGN_MODELS[topic]
  const inputs = (params: Params) => {
    const { x, y, value } = systemDesignReading(topic, params)
    return [`${model.xLabel}: ${x}`, `${model.yLabel}: ${y}`, `${model.metric}: ${value}`]
  }
  return {
    init: () => ({ timer: { t: 0 }, signature: '', cursor: 0, queue: [] }),
    tick(state, ctx, dt) {
      const story = SYSTEM_DESIGN_STORIES[topic]
      if (story) {
        const r = systemDesignReading(topic, ctx.params)
        const signature = `${r.x}|${r.y}`
        if (signature !== state.signature) {
          state.signature = signature
          state.queue = []
        }
        // A live system never stops: when a round is sent, the next one starts.
        every(state.timer, ctx.traffic, dt, () => {
          if (!state.queue.length) state.queue = round(story.flows, r)
          const next = state.queue.shift()
          if (!next) return
          const { flow, i } = next
          ctx.emit({
            hops: flow.hops,
            color: COLORS[flow.color],
            tag: text(flow.tag, r, i),
            back: flow.back,
            backColor: flow.backColor && COLORS[flow.backColor],
            backTag: text(flow.backTag, r, i),
            dropAt: flow.dropAt,
            dropTag: text(flow.dropTag, r, i),
          })
          if (flow.log) ctx.log(flow.log.node, text(flow.log.line, r, i) ?? '', flow.log.tone)
        })
        return
      }
      const trace = inputs(ctx.params)
      const signature = trace.join('|')
      if (signature !== state.signature) {
        state.signature = signature
        state.cursor = 0
        state.timer.t = 0
      }
      every(state.timer, ctx.traffic, dt, () => {
        if (state.cursor >= trace.length) return
        const part = ['a', 'b', 'c'][state.cursor]
        ctx.emit({ hops: ['client', 'control', part, 'result'], color: part === 'c' ? COLORS.hit : COLORS.request, tag: trace[state.cursor] })
        state.cursor++
      })
    },
    stats(_state, ctx) {
      const story = SYSTEM_DESIGN_STORIES[topic]
      if (story) {
        const r = systemDesignReading(topic, ctx.params)
        return story.readings.map(({ node, label, value }) => ({ node, label, value: String(value(r)), num: value(r) }))
      }
      const { x, y, value } = systemDesignReading(topic, ctx.params)
      return [
        { node: 'client', label: model.xLabel, value: String(x), num: x },
        { node: 'control', label: model.yLabel, value: String(y), num: y },
        { node: 'result', label: model.metric, value: String(value), num: value },
      ]
    },
    config(_state, ctx) {
      const story = SYSTEM_DESIGN_STORIES[topic]
      if (story?.config) return [{ node: story.config.node, path: story.config.path, text: story.config.text(systemDesignReading(topic, ctx.params)) }]
      return [{ node: 'control', path: '/example/example.txt', text: inputs(ctx.params).join('\n') }]
    },
  }
}
