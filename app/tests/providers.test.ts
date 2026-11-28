import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS, subjectCounts } from '../src/lib/explore'
import { PROVIDER_MODELS, providerReading, type ProviderTopic } from '@runeazy/learn-engine/sim/scenarios/providers'
import { getScenario } from '@runeazy/learn-engine/sim/registry'
import { presentScene } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { parseRoute, topicPath } from '../src/lib/route'

describe('cloud provider topics', () => {
  it('opens every AWS, Google Cloud and Azure topic with no placeholders', () => {
    for (const [id, count] of [['aws', 21], ['gcp', 20], ['azure', 22]] as const) {
      const subject = SUBJECTS.find((s) => s.id === id)!
      expect(subjectCounts(subject).coming, id).toBe(0)
      const added = subject.levels.flatMap((l) => l.items).filter((item) => typeof item === 'string' && item.startsWith(id + '-'))
      expect(added, id).toHaveLength(count)
      for (const topic of added) {
        if (typeof topic !== 'string') throw new Error('Expected a built topic')
        expect(parseRoute(topicPath(topic)).lessonId).toBe(topic)
        expect(getLesson(topic)?.real?.sources[0].url).toMatch(/^https:\/\//)
      }
    }
    expect(Object.keys(PROVIDER_MODELS)).toHaveLength(63)
  })
  it('uses each live preset in its worked text and displayed result', () => {
    for (const topic of Object.keys(PROVIDER_MODELS) as ProviderTopic[]) {
      const lesson = getLesson(topic)!
      const values = lesson.tries!.map((moves) => {
        const first = moves![0]
        return providerReading(topic, 'set' in first ? first.set : {}).value.toFixed(2)
      })
      for (const view of lesson.inside!) {
        expect(view.steps.map((s) => Array.isArray(s.set?.state) && s.set.state.find((cell) => cell.id === 'value')?.text), topic)
          .toEqual([values[0], values[1], values[0], values[2], values[2]])
        expect(view.steps[2].text, topic).toContain(`gives ${values[0]} for`)
      }
      lesson.walkthroughs.forEach((walk, i) => expect(walk.steps[2].text, topic).toContain(`gives ${values[i]} for`))
      expect(lesson.experiments![1].why, topic).toContain(`gives ${values[1]} for`)
    }
  })

  it('matches every experiment target to the registered live simulation', () => {
    for (const topic of Object.keys(PROVIDER_MODELS) as ProviderTopic[]) {
      const lesson = getLesson(topic)!
      const scenario = getScenario(topic)
      expect(scenario).toBeTruthy()
      expect(lesson.quiz.length).toBeGreaterThanOrEqual(3)
      for (const [i, experiment] of lesson.experiments!.entries()) {
        const first = lesson.tries![i]![0]
        const setup = 'set' in first ? first.set : {}
        const reading = providerReading(topic, setup)
        expect(Number.isFinite(reading.value), topic).toBe(true)
        for (const target of experiment.expect ?? []) {
          expect(target.stat, topic).toBe(reading.label)
          if (target.goes === 'zero') expect(reading.value, topic).toBe(0)
          if (target.goes === 'above') expect(reading.value, topic).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(reading.value, topic).toBeLessThan(target.value!)
        }
      }
    }
  })

  it.each([
    'aws-regions-and-availability-zones',
    'gcp-regions-and-zones',
    'azure-regions-and-availability-zones',
  ])('%s draws distinct zone replicas and routes only to survivors', (topic) => {
    const scene = getLesson(topic)!.scene
    const params = { x: 3, y: 2 }
    const engine = new SimEngine(scene, 1)
    for (let tick = 0; tick < 100; tick++) engine.step(.05, { params, failed: [] })
    const present = presentScene(scene, params)
    expect(present.edges).toEqual([
      ['client', 'result'], ['control', 'result'], ['result', 'a'], ['result', 'b'], ['result', 'c'],
    ])
    expect(engine.drain().cut).toEqual([['result', 'a'], ['result', 'b']])
    expect(new Set(engine.frame().tags.map(({ text }) => text))).toEqual(new Set(['Zone 3']))
  })
})
