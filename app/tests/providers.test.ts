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
import { cfrontOutcome } from '@runeazy/learn-engine/sim/scenarios/awsCloudfront'
import { kinesisOutcome } from '@runeazy/learn-engine/sim/scenarios/awsKinesis'
import { apigwOutcome, apigwBurstSeconds } from '@runeazy/learn-engine/sim/scenarios/awsApiGateway'
import { cwalarmOutcome, cwalarmState, type CwPoint } from '@runeazy/learn-engine/sim/scenarios/awsCloudwatch'
import { sqsOutcome } from '@runeazy/learn-engine/sim/scenarios/awsSqs'
import { rdsOutcome } from '@runeazy/learn-engine/sim/scenarios/awsRds'
import { r53Outcome } from '@runeazy/learn-engine/sim/scenarios/awsRoute53'
import { ecacheOutcome } from '@runeazy/learn-engine/sim/scenarios/awsElasticache'
import { ebsOutcome } from '@runeazy/learn-engine/sim/scenarios/awsEbs'
import { dynamoOutcome } from '@runeazy/learn-engine/sim/scenarios/awsDynamo'
import { cfnOutcome } from '@runeazy/learn-engine/sim/scenarios/awsCloudformation'
import { elbOutcome } from '@runeazy/learn-engine/sim/scenarios/awsElb'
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

  it('splits the cache by what the key adds and holds max-age within the policy TTLs (CloudFront cache policy docs)', () => {
    expect(cfrontOutcome({ key: 'query', origin: '60', minttl: 0 })).toMatchObject({ variants: 30, ttl: 60, originRequests: 1800, hitRatio: 50 })
    expect(cfrontOutcome({ key: 'none', origin: '60', minttl: 0 })).toMatchObject({ entries: 1, originRequests: 60, hitRatio: 98.3 })
    expect(cfrontOutcome({ key: 'cookies', origin: '600', minttl: 0 })).toMatchObject({ entries: 3600, originRequests: 3600, hitRatio: 0 })
    expect(cfrontOutcome({ key: 'none', origin: '60', minttl: 600 })).toMatchObject({ ttl: 600, originRequests: 6 })
    expect(cfrontOutcome({ key: 'none', origin: 'none', minttl: 0 })).toMatchObject({ ttl: 86400, originRequests: 1 })
    expect(cfrontOutcome({ key: 'none', origin: 'nostore', minttl: 0 })).toMatchObject({ ttl: 0, entries: 0, originRequests: 3600 })
    expect(cfrontOutcome({ key: 'query', origin: 'nostore', minttl: 300 })).toMatchObject({ ttl: 300, originRequests: 360, hitRatio: 90 })
  })

  it('throttles the shard of a hot partition key and shares 2 MB a second among polling consumers (Kinesis Data Streams docs)', () => {
    expect(kinesisOutcome({ shards: 4, key: 'shop', fanout: false })).toMatchObject({ hotIn: 1500, otherIn: 300, throttled: 500, share: 500, behind: 500, orders: 14, needed: 5 })
    expect(kinesisOutcome({ shards: 8, key: 'shop', fanout: false })).toMatchObject({ hotIn: 1350, otherIn: 150, throttled: 350 })
    expect(kinesisOutcome({ shards: 6, key: 'shop', fanout: false }).throttled).toBe(400)
    expect(kinesisOutcome({ shards: 4, key: 'session', fanout: false })).toMatchObject({ hotIn: 600, throttled: 0, behind: 400, orders: 20 })
    expect(kinesisOutcome({ shards: 5, key: 'session', fanout: false })).toMatchObject({ hotIn: 480, throttled: 0, behind: 0 })
    expect(kinesisOutcome({ shards: 4, key: 'session', fanout: true })).toMatchObject({ share: 2000, behind: 0, orders: 24, needed: 3 })
    expect(kinesisOutcome({ shards: 2, key: 'session', fanout: true })).toMatchObject({ throttled: 400, accepted: 2000, behind: 0 })
  })

  it('applies usage plan, method and account token buckets in the documented order (API Gateway throttling docs)', () => {
    expect(apigwOutcome({ partner: 3000, plan: 0, method: false })).toMatchObject({ appThrottled: 0, partnerThrottled: 0, backend: 6000, burstSeconds: null, by: 'nothing' })
    expect(apigwOutcome({ partner: 12000, plan: 0, method: false })).toMatchObject({ appThrottled: 1000, partnerThrottled: 4000, backend: 10000, errorRate: 33, burstSeconds: 1, by: 'account limit' })
    expect(apigwOutcome({ partner: 12000, plan: 0, method: true })).toMatchObject({ appThrottled: 1800, partnerThrottled: 7200, backend: 6000, headroom: 4000, burstSeconds: 0.33 })
    expect(apigwOutcome({ partner: 12000, plan: 2000, method: true })).toMatchObject({ appThrottled: 0, partnerThrottled: 10000, backend: 5000, burstSeconds: 0.1, by: 'usage plan' })
    expect(apigwOutcome({ partner: 12000, plan: 5000, method: true })).toMatchObject({ appThrottled: 750, byPlan: 7000, byMethod: 2000, byAccount: 0 })
    expect(apigwOutcome({ partner: 21000, plan: 0, method: false })).toMatchObject({ appThrottled: 1750, partnerThrottled: 12250 })
    expect(apigwBurstSeconds(5000, 10000, 14000)).toBe(1.25)
  })

  it('needs M breaching data points of the last 3 and fills gaps only after looking back (CloudWatch alarm docs)', () => {
    expect(cwalarmOutcome({ period: 60, m: 1, missing: 'missing' })).toMatchObject({ falseAlarms: 1, spikeAlarmMinutes: 3, faultMinutes: 1, silentState: 'INSUFFICIENT_DATA', silentMinutes: 5, notified: 1 })
    expect(cwalarmOutcome({ period: 60, m: 2, missing: 'missing' })).toMatchObject({ falseAlarms: 0, faultMinutes: 2, pages: 1 })
    expect(cwalarmOutcome({ period: 60, m: 2, missing: 'breaching' })).toMatchObject({ silentState: 'ALARM', silentMinutes: 4, notified: 2 })
    expect(cwalarmOutcome({ period: 300, m: 2, missing: 'breaching' })).toMatchObject({ spikeValue: 51, falseAlarms: 0, faultMinutes: 10, silentMinutes: 20, interval: 15 })
    expect(cwalarmOutcome({ period: 300, m: 3, missing: 'notBreaching' })).toMatchObject({ faultMinutes: 15, silentState: 'OK' })
    expect(cwalarmOutcome({ period: 60, m: 3, missing: 'ignore' }).silentState).toBe('OK')
    // The user guide's example tables: 0 not breaching, X breaching, - missing; states for missing, ignore, breaching, notBreaching.
    const points = (text: string): CwPoint[] => text.split(' ').map((c) => (c === '0' ? 'ok' : c === 'X' ? 'breach' : 'none'))
    const states = (text: string, m: number) => ['missing', 'ignore', 'breaching', 'notBreaching'].map((treat) => cwalarmState(points(text), m, treat, 'OK'))
    expect(states('0 - X - X', 3)).toEqual(['OK', 'OK', 'OK', 'OK'])
    expect(states('0 - - - -', 3)).toEqual(['OK', 'OK', 'OK', 'OK'])
    expect(states('- - - - -', 3)).toEqual(['INSUFFICIENT_DATA', 'OK', 'ALARM', 'OK'])
    expect(cwalarmState(points('- - - - -'), 3, 'ignore', 'ALARM')).toBe('ALARM')
    expect(states('0 X X - X', 3)).toEqual(['ALARM', 'ALARM', 'ALARM', 'ALARM'])
    expect(states('0 - X - X', 2)).toEqual(['ALARM', 'ALARM', 'ALARM', 'ALARM'])
    expect(states('0 0 X 0 X', 2)).toEqual(['ALARM', 'ALARM', 'ALARM', 'ALARM'])
    expect(states('0 - X - -', 2)).toEqual(['OK', 'OK', 'ALARM', 'OK'])
    expect(states('- - - - 0', 2)).toEqual(['OK', 'OK', 'ALARM', 'OK'])
    expect(states('- - X - -', 3).slice(2)).toEqual(['ALARM', 'OK'])
    expect(states('- - - X -', 2).slice(2)).toEqual(['ALARM', 'OK'])
  })

  it('redelivers when work outlasts the visibility timeout and dead-letters past maxReceiveCount (SQS docs)', () => {
    expect(sqsOutcome({ visibility: 30, work: 45, crash: false })).toMatchObject({ receives: 2, invoices: 2, duplicates: 1, dead: false })
    expect(sqsOutcome({ visibility: 60, work: 45, crash: false })).toMatchObject({ receives: 1, invoices: 1, duplicates: 0, dead: false })
    expect(sqsOutcome({ visibility: 60, work: 45, crash: true })).toMatchObject({ receives: 5, invoices: 0, dead: true, deadAfter: 300 })
    expect(sqsOutcome({ visibility: 120, work: 45, crash: true }).deadAfter).toBe(600)
    expect(sqsOutcome({ visibility: 10, work: 60, crash: false })).toMatchObject({ receives: 5, invoices: 5, dead: true, deadAfter: 50 })
    expect(sqsOutcome({ visibility: 20, work: 75, crash: false })).toMatchObject({ receives: 4, dead: false, copies: 2 })
  })

  it('counts the copies left and picks the documented recovery (RDS Multi-AZ and Aurora docs)', () => {
    expect(rdsOutcome({ deploy: 'single', fails: 'az', replica: false })).toMatchObject({ left: 0, instances: 0, path: 'restore', writesLost: 'up to 5 min' })
    expect(rdsOutcome({ deploy: 'single', fails: 'az', replica: true })).toMatchObject({ left: 0, instances: 1, path: 'promote', automatic: false })
    expect(rdsOutcome({ deploy: 'multiaz', fails: 'az', replica: false })).toMatchObject({ left: 1, path: 'failover', seconds: 120, writesLost: 'none' })
    expect(rdsOutcome({ deploy: 'multiaz', fails: 'az1', replica: false })).toMatchObject({ left: 0, path: 'restore' })
    expect(rdsOutcome({ deploy: 'aurora', fails: 'az', replica: true })).toMatchObject({ left: 4, writable: true, path: 'failover', seconds: 60 })
    expect(rdsOutcome({ deploy: 'aurora', fails: 'az1', replica: true })).toMatchObject({ left: 3, writable: false, readable: true, waitsForRepair: true, writesLost: 'none' })
    expect(rdsOutcome({ deploy: 'aurora', fails: 'instance', replica: false })).toMatchObject({ left: 6, path: 'recreate', seconds: 600 })
    expect(rdsOutcome({ deploy: 'aurora', fails: 'az', replica: false })).toMatchObject({ left: 4, instances: 0, path: 'create', automatic: false })
  })

  it('adds detection (interval x threshold) to one TTL of cached answers (Route 53 health check docs)', () => {
    expect(r53Outcome({ interval: 30, threshold: 3, ttl: 3600 })).toMatchObject({ detect: 90, moved: 3690, minutes: 61.5, queries: 2000, met: false })
    expect(r53Outcome({ interval: 30, threshold: 3, ttl: 60 })).toMatchObject({ detect: 90, moved: 150, queries: 120000, met: true })
    expect(r53Outcome({ interval: 10, threshold: 3, ttl: 60 })).toMatchObject({ detect: 30, moved: 90, perMinute: 6 })
    expect(r53Outcome({ interval: 10, threshold: 1, ttl: 60 })).toMatchObject({ detect: 10, moved: 70 })
    expect(r53Outcome({ interval: 10, threshold: 5, ttl: 300 })).toMatchObject({ detect: 50, moved: 350, queries: 24000, met: false })
    expect(r53Outcome({ interval: 30, threshold: 10, ttl: 60 })).toMatchObject({ detect: 300, moved: 360, met: false })
  })

  it('keeps 25% of a node away from data and forks a save only when the copies fit (ElastiCache reserved memory docs)', () => {
    expect(ecacheOutcome({ node: 'cache.m7g.large', reserve: 25, rewrite: 20 })).toMatchObject({ maxmemory: 4.79, evicted: 1.21, free: 1.59, cow: 0.96, forked: true, usage: 100 })
    expect(ecacheOutcome({ node: 'cache.m7g.large', reserve: 0, rewrite: 20 })).toMatchObject({ maxmemory: 6.38, evicted: 0, free: 0.38, cow: 1.2, forked: false, lowReserve: true })
    expect(ecacheOutcome({ node: 'cache.r7g.large', reserve: 25, rewrite: 20 })).toMatchObject({ maxmemory: 9.8, evicted: 0, free: 7.07, forked: true, usage: 61 })
    expect(ecacheOutcome({ node: 'cache.r7g.large', reserve: 25, rewrite: 100 })).toMatchObject({ cow: 6, save: 'forked' })
    expect(ecacheOutcome({ node: 'cache.m7g.large', reserve: 25, rewrite: 40 }).save).toBe('forkless')
    expect(ecacheOutcome({ node: 'cache.m7g.large', reserve: 30, rewrite: 40 })).toMatchObject({ maxmemory: 4.47, evicted: 1.53, save: 'forked' })
    expect(ecacheOutcome({ node: 'cache.m7g.large', reserve: 35, rewrite: 20 }).evicted).toBe(1.85)
    expect(ecacheOutcome({ node: 'cache.r7g.xlarge', reserve: 25, rewrite: 20 }).maxmemory).toBe(19.74)
  })

  it('drains 5.4 million I/O credits at the rate above a gp2 baseline of 3 IOPS per GiB (EBS General Purpose SSD docs)', () => {
    expect(ebsOutcome({ type: 'gp2', size: 100, iops: 1500 })).toMatchObject({ baseline: 300, drain: 1200, seconds: 4500, lasts: 75, sustained: 300, short: 1200, refill: 5, lowest: 0 })
    expect(ebsOutcome({ type: 'gp2', size: 100, iops: 3000 })).toMatchObject({ seconds: 2000, lasts: 33.3, short: 2700 })
    expect(ebsOutcome({ type: 'gp2', size: 750, iops: 3000 })).toMatchObject({ baseline: 2250, seconds: 7200 })
    expect(ebsOutcome({ type: 'gp2', size: 200, iops: 2400 }).lasts).toBe(50)
    expect(ebsOutcome({ type: 'gp2', size: 500, iops: 1500 })).toMatchObject({ lasts: null, short: 0, lowest: 100 })
    expect(ebsOutcome({ type: 'gp2', size: 1000, iops: 3000 })).toMatchObject({ baseline: 3000, bucket: false, lasts: null, refill: null, short: 0 })
    expect(ebsOutcome({ type: 'gp2', size: 20, iops: 600 }).baseline).toBe(100)
    expect(ebsOutcome({ type: 'gp3', size: 100, iops: 3000 })).toMatchObject({ baseline: 3000, lasts: null, sustained: 3000, short: 0, lowest: null })
  })

  it('charges reads per 4 KB and writes per 1 KB against one partition\'s 3,000 and 1,000 units (DynamoDB docs)', () => {
    expect(dynamoOutcome({ key: 'date', size: 10, strong: true })).toMatchObject({ readUnits: 3, writeUnits: 10, read: { load: 3600, throttled: 200, used: 50 }, write: { load: 3000, throttled: 200, used: 25 } })
    expect(dynamoOutcome({ key: 'date', size: 10, strong: false })).toMatchObject({ readUnits: 1.5, read: { throttled: 0 }, write: { throttled: 200 } })
    expect(dynamoOutcome({ key: 'date', size: 3, strong: false }).write).toMatchObject({ perPartition: 900, throttled: 0 })
    expect(dynamoOutcome({ key: 'date', size: 8, strong: true }).read).toMatchObject({ perPartition: 2400, evenShare: 1500, throttled: 0 })
    expect(dynamoOutcome({ key: 'date', size: 20, strong: true }).readUnits).toBe(5)
    expect(dynamoOutcome({ key: 'customer', size: 10, strong: true })).toMatchObject({ spread: 4, otherReads: 900, otherWrites: 750, throttled: 0 })
    expect(dynamoOutcome({ key: 'date', size: 5, strong: false }).write.throttled).toBe(100)
  })

  it('updates a DB instance in place or replaces it by property, and rolls back a failed update (CloudFormation docs)', () => {
    expect(cfnOutcome({ change: 'name', policy: 'Delete', fail: false })).toMatchObject({ requires: 'Replacement', replacement: true, policyAction: 'ReplaceAndDelete', replaced: 1, lost: 40, appData: 0, status: 'UPDATE_COMPLETE' })
    expect(cfnOutcome({ change: 'class', policy: 'Delete', fail: false })).toMatchObject({ requires: 'Some interruptions', replacement: false, replaced: 0, interruptions: 1, lost: 0 })
    expect(cfnOutcome({ change: 'tags', policy: 'Delete', fail: false })).toMatchObject({ requires: 'No interruption', interruptions: 0, replaced: 0, appData: 40 })
    expect(cfnOutcome({ change: 'name', policy: 'Snapshot', fail: false })).toMatchObject({ policyAction: 'ReplaceAndSnapshot', lost: 0, snapshots: 1, instances: 1, appData: 0 })
    expect(cfnOutcome({ change: 'name', policy: 'Retain', fail: false })).toMatchObject({ lost: 0, retained: 1, instances: 2 })
    expect(cfnOutcome({ change: 'name', policy: 'Delete', fail: true })).toMatchObject({ status: 'UPDATE_ROLLBACK_COMPLETE', created: 1, rolledBack: 1, replaced: 0, lost: 0, appData: 40 })
    expect(cfnOutcome({ change: 'class', policy: 'Delete', fail: true }).interruptions).toBe(2)
  })

  it('keeps each node inside its zone unless cross-zone is on, and removes a target after two failed checks (ELB docs)', () => {
    expect(elbOutcome({ cross: false, zoneA: 2, fail: 'none' })).toMatchObject({ shareA: 25, shareB: 6.25, perA: 200, perB: 50, over: 200, sentToFailed: 0 })
    expect(elbOutcome({ cross: true, zoneA: 2, fail: 'none' })).toMatchObject({ shareA: 10, shareB: 10, perA: 80, perB: 80, over: 0 })
    expect(elbOutcome({ cross: false, zoneA: 2, fail: '30' })).toMatchObject({ detect: 60, recover: 150, sentToFailed: 12000, perA: 400, over: 300 })
    expect(elbOutcome({ cross: true, zoneA: 2, fail: '30' })).toMatchObject({ sentToFailed: 4800, perA: 89, perB: 89, over: 0 })
    expect(elbOutcome({ cross: false, zoneA: 2, fail: '10' })).toMatchObject({ detect: 20, recover: 50, sentToFailed: 4000, over: 300 })
    expect(elbOutcome({ cross: false, zoneA: 3, fail: '30' })).toMatchObject({ healthyA: 2, perA: 200, over: 200 })
    expect(elbOutcome({ cross: false, zoneA: 1, fail: '30' })).toMatchObject({ zoneOut: true, nodeA: 0, nodeB: 100, perB: 89, over: 0 })
    expect(elbOutcome({ cross: false, zoneA: 5, fail: 'none' })).toMatchObject({ perA: 80, perB: 80, over: 0 })
  })

  it('routes by longest prefix and needs reply rules in a stateless ACL (Amazon VPC docs)', () => {
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: true }).completed).toBe(3)
    expect(vpcOutcome({ route: 'igw', publicIp: false, nacl: true }).completed).toBe(1)
    expect(vpcOutcome({ route: 'nat', publicIp: false, nacl: true }).flows.map((f) => f.ok)).toEqual([false, true, true])
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: false }).completed).toBe(0)
    expect(vpcOutcome({ route: 'none', publicIp: true, nacl: true }).route).toBeNull()
  })
})
