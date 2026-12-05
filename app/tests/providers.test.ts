import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { SUBJECTS, subjectCounts } from '../src/lib/explore'
import { PROVIDER_MODELS, PROVIDER_REBUILT, providerReading, type ProviderTopic } from '@runeazy/learn-engine/sim/scenarios/providers'
import { zonesOutcome } from '@runeazy/learn-engine/sim/scenarios/awsZones'
import { iamOutcome } from '@runeazy/learn-engine/sim/scenarios/awsIam'
import { vpcOutcome } from '@runeazy/learn-engine/sim/scenarios/awsVpc'
import { ec2Outcome } from '@runeazy/learn-engine/sim/scenarios/awsEc2'
import { asgOutcome } from '@runeazy/learn-engine/sim/scenarios/awsAsg'
import { lambdaOutcome } from '@runeazy/learn-engine/sim/scenarios/awsLambda'
import { ecsOutcome } from '@runeazy/learn-engine/sim/scenarios/awsEcs'
import { eksOutcome, eksReservedCpu } from '@runeazy/learn-engine/sim/scenarios/awsEks'
import { s3Outcome } from '@runeazy/learn-engine/sim/scenarios/awsS3'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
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
  const TEMPLATED = (Object.keys(PROVIDER_MODELS) as ProviderTopic[]).filter((topic) => !PROVIDER_REBUILT.has(topic))
  it('uses each live preset in its worked text and displayed result', () => {
    for (const topic of TEMPLATED) {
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
    for (const topic of TEMPLATED) {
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

  it('runs every rebuilt AWS lesson\'s experiments through its own model', () => {
    for (const topic of PROVIDER_REBUILT) {
      const lesson = getLesson(topic)!
      for (const [i, experiment] of lesson.experiments!.entries()) {
        const first = lesson.tries![i]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in first ? first.set : {}) }
        const engine = new SimEngine(lesson.scene, 3)
        for (let tick = 0; tick < 200; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((stat) => stat.label === target.stat)?.num
          expect(value, `${topic} experiment ${i}`).toBeDefined()
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })

  it('sizes zones for static stability as AWS describes it (Builders\' Library)', () => {
    expect(zonesOutcome({ zones: 3, provision: 'static', failed: false })).toMatchObject({ total: 9, load: 67, over: 50, dropped: 0 })
    expect(zonesOutcome({ zones: 3, provision: 'static', failed: true })).toMatchObject({ healthy: 6, load: 100, dropped: 0, toLaunch: 0 })
    expect(zonesOutcome({ zones: 3, provision: 'peak', failed: true })).toMatchObject({ healthy: 4, dropped: 200, toLaunch: 2 })
    expect(zonesOutcome({ zones: 2, provision: 'static', failed: true })).toMatchObject({ total: 12, over: 100, dropped: 0 })
    expect(zonesOutcome({ zones: 2, provision: 'peak', failed: true }).dropped).toBe(300)
  })

  it('evaluates IAM requests in the documented order: explicit deny, then an Allow within the boundary', () => {
    expect(iamOutcome({ identity: 'readwrite', boundary: false, deny: true })).toMatchObject({ allowed: 2, explicit: 1, implicit: 1, payroll: false })
    expect(iamOutcome({ identity: 'broad', boundary: false, deny: true })).toMatchObject({ allowed: 3, explicit: 1, payroll: true })
    expect(iamOutcome({ identity: 'broad', boundary: true, deny: true })).toMatchObject({ allowed: 2, payroll: false })
    expect(iamOutcome({ identity: 'broad', boundary: true, deny: false })).toMatchObject({ allowed: 3, explicit: 0 })
    expect(iamOutcome({ identity: 'read', boundary: false, deny: false })).toMatchObject({ allowed: 1, implicit: 3 })
  })

  it('spends and earns CPU credits as the EC2 credit table says (burstable performance docs)', () => {
    expect(ec2Outcome({ type: 't3.micro', demand: 40, unlimited: true })).toMatchObject({ spend: 48, net: -36, lasts: 8, delivered: 40, extra: 14.4 })
    expect(ec2Outcome({ type: 't3.micro', demand: 40, unlimited: false })).toMatchObject({ lasts: 8, delivered: 10, extra: 0 })
    expect(ec2Outcome({ type: 't3.large', demand: 40, unlimited: false })).toMatchObject({ net: -12, lasts: 72, delivered: 40 })
    expect(ec2Outcome({ type: 'm5.large', demand: 40, unlimited: true })).toMatchObject({ lasts: null, delivered: 40, extra: 0 })
    expect(ec2Outcome({ type: 't3.micro', demand: 60, unlimited: false }).lasts).toBe(4.8)
    expect(ec2Outcome({ type: 't3.micro', demand: 10, unlimited: false }).lasts).toBeNull()
  })

  it('rounds desired capacity up and stays short for the metric period plus the boot (target tracking docs)', () => {
    expect(asgOutcome({ target: 50, detailed: false, warm: false })).toMatchObject({ before: 12, after: 30, minutes: 9, dropped: 300, load: 125 })
    expect(asgOutcome({ target: 50, detailed: true, warm: false }).minutes).toBe(5)
    expect(asgOutcome({ target: 50, detailed: true, warm: true }).minutes).toBe(2)
    expect(asgOutcome({ target: 70, detailed: true, warm: true })).toMatchObject({ before: 9, after: 22, dropped: 600 })
    expect(asgOutcome({ target: 70, detailed: false, warm: true }).minutes).toBe(6)
  })

  it('shares one account pool and treats a reservation as floor and ceiling (Lambda concurrency docs)', () => {
    expect(lambdaOutcome({ image: 300, reserve: 0, cap: false })).toMatchObject({ checkoutThrottled: 0, imageThrottled: 0, inUse: 800 })
    expect(lambdaOutcome({ image: 900, reserve: 0, cap: false })).toMatchObject({ checkoutThrottled: 200, imageThrottled: 450, inUse: 1000 })
    expect(lambdaOutcome({ image: 900, reserve: 200, cap: false })).toMatchObject({ checkoutThrottled: 0, imageThrottled: 500 })
    expect(lambdaOutcome({ image: 900, reserve: 0, cap: true })).toMatchObject({ checkoutThrottled: 0, imageThrottled: 700, pool: 600 })
    expect(lambdaOutcome({ image: 0, reserve: 100, cap: false }).checkoutThrottled).toBe(200)
    expect(lambdaOutcome({ image: 700, reserve: 0, cap: false }).checkoutThrottled).toBe(150)
  })

  it('rounds the minimum up and the maximum down, and trips the circuit breaker at 3 (ECS deployment docs)', () => {
    expect(ecsOutcome({ min: 100, max: 200, broken: false })).toMatchObject({ stopFirst: 0, startFirst: 4, rounds: 1, peak: 8, dropped: 0, state: 'completed' })
    expect(ecsOutcome({ min: 50, max: 100, broken: false })).toMatchObject({ minHealthy: 2, rounds: 2, lowest: 2, peak: 4, dropped: 150 })
    expect(ecsOutcome({ min: 75, max: 100, broken: false })).toMatchObject({ minHealthy: 3, rounds: 4, dropped: 50 })
    expect(ecsOutcome({ min: 100, max: 125, broken: false })).toMatchObject({ maxRunning: 5, rounds: 4, peak: 5, dropped: 0 })
    expect(ecsOutcome({ min: 100, max: 100, broken: false })).toMatchObject({ stuck: true, state: 'stuck' })
    expect(ecsOutcome({ min: 100, max: 200, broken: true })).toMatchObject({ threshold: 3, failed: 3, dropped: 0, state: 'rolled back' })
  })

  it('caps Pods by network interfaces, then by the 110 cap and CPU (EKS maxPods docs, EKS AMI)', () => {
    expect(eksReservedCpu(2)).toBe(70)
    expect(eksReservedCpu(4)).toBe(80)
    expect(eksOutcome({ type: 'm5.large', prefix: false, replicas: 150 })).toMatchObject({ maxPods: 29, running: 116, pending: 34, cpuUsed: 75, limit: 'IP addresses' })
    expect(eksOutcome({ type: 't3.medium', prefix: false, replicas: 150 })).toMatchObject({ maxPods: 17, pending: 82 })
    expect(eksOutcome({ type: 'm5.xlarge', prefix: false, replicas: 150 })).toMatchObject({ maxPods: 58, pending: 0 })
    expect(eksOutcome({ type: 'm5.large', prefix: true, replicas: 150 })).toMatchObject({ maxPods: 110, byCpu: 38, pending: 0, limit: 'CPU requests' })
    expect(eksOutcome({ type: 'm5.large', prefix: true, replicas: 240 }).pending).toBe(88)
    expect(eksOutcome({ type: 'm5.large', prefix: false, replicas: 120 }).pending).toBe(4)
  })

  it('serves 3,500 writes or 11,000 reads per partitioned prefix (S3 performance docs)', () => {
    expect(s3Outcome({ scheme: 'date', rate: 8000, op: 'PUT' })).toMatchObject({ prefixes: 1, slow: 4500, errorRate: 56 })
    expect(s3Outcome({ scheme: 'date', rate: 8000, op: 'GET' }).slow).toBe(0)
    expect(s3Outcome({ scheme: 'hash', rate: 8000, op: 'PUT' })).toMatchObject({ prefixes: 16, perPrefix: 500, slow: 0 })
    expect(s3Outcome({ scheme: 'hash', rate: 20000, op: 'PUT' })).toMatchObject({ perPrefix: 1250, slow: 0 })
    expect(s3Outcome({ scheme: 'date', rate: 14000, op: 'GET' }).slow).toBe(3000)
  })

  it('routes by longest prefix and needs reply rules in a stateless ACL (Amazon VPC docs)', () => {
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: true }).completed).toBe(3)
    expect(vpcOutcome({ route: 'igw', publicIp: false, nacl: true }).completed).toBe(1)
    expect(vpcOutcome({ route: 'nat', publicIp: false, nacl: true }).flows.map((f) => f.ok)).toEqual([false, true, true])
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: false }).completed).toBe(0)
    expect(vpcOutcome({ route: 'none', publicIp: true, nacl: true }).route).toBeNull()
  })
})
