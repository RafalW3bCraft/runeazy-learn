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
import { gorgOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpOrg'
import { gzoneOutcome, gzoneEven } from '@runeazy/learn-engine/sim/scenarios/gcpZones'
import { giamOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpIam'
import { gvpcOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpVpc'
import { gceOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpCompute'
import { gkeAutopilotRequest, gkeOutcome, gkeReservedCpu } from '@runeazy/learn-engine/sim/scenarios/gcpGke'
import { grunOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpCloudRun'
import { gfnOutcome, gfnSchedule } from '@runeazy/learn-engine/sim/scenarios/gcpFunctions'
import { gcsOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpStorage'
import { gpdOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpDisk'
import { gsqlOutcome, gsqlDefaultMaxConnections, gsqlPoolers } from '@runeazy/learn-engine/sim/scenarios/gcpSqlPool'
import { gspanOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpSpanner'
import { gfireOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpFirestore'
import { gmemOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpMemorystore'
import { glbOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpLoadBalancing'
import { gdnsOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpDns'
import { gcdnOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpCdn'
import { gtopicOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpTopics'
import { gbqOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpBigQuery'
import { gmonOutcome } from '@runeazy/learn-engine/sim/scenarios/gcpMonitoring'
import { azsubOutcome } from '@runeazy/learn-engine/sim/scenarios/azureSub'
import { azzoneOutcome, azzonePlacement } from '@runeazy/learn-engine/sim/scenarios/azureZones'
import { azvnetOutcome } from '@runeazy/learn-engine/sim/scenarios/azureVnet'
import { azvmOutcome } from '@runeazy/learn-engine/sim/scenarios/azureVmss'
import { azappOutcome } from '@runeazy/learn-engine/sim/scenarios/azureAppService'
import { azfnOutcome } from '@runeazy/learn-engine/sim/scenarios/azureFunctions'
import { aksOutcome, aksSurgeNodes } from '@runeazy/learn-engine/sim/scenarios/azureAks'
import { acaOutcome } from '@runeazy/learn-engine/sim/scenarios/azureContainerApps'
import { azblobOutcome } from '@runeazy/learn-engine/sim/scenarios/azureBlob'
import { azsqlOutcome } from '@runeazy/learn-engine/sim/scenarios/azureSql'
import { cosmosOutcome } from '@runeazy/learn-engine/sim/scenarios/azureCosmos'
import { azredisOutcome } from '@runeazy/learn-engine/sim/scenarios/azureRedis'
import { azconsOutcome } from '@runeazy/learn-engine/sim/scenarios/azureConsistency'
import { azlbOutcome } from '@runeazy/learn-engine/sim/scenarios/azureLb'
import { afdOutcome } from '@runeazy/learn-engine/sim/scenarios/azureFrontDoor'
import { azdnsOutcome } from '@runeazy/learn-engine/sim/scenarios/azureDns'
import { azsbOutcome } from '@runeazy/learn-engine/sim/scenarios/azureServiceBus'
import { azehOutcome } from '@runeazy/learn-engine/sim/scenarios/azureEventHubs'
import { azmonOutcome } from '@runeazy/learn-engine/sim/scenarios/azureMonitor'
import { bicepOutcome } from '@runeazy/learn-engine/sim/scenarios/azureBicep'
import { azdiskOutcome } from '@runeazy/learn-engine/sim/scenarios/azureDisk'
import { azrbacOutcome } from '@runeazy/learn-engine/sim/scenarios/azureRbac'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { getScenario } from '@runeazy/learn-engine/sim/registry'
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

  it('inherits, merges with DENY winning, replaces and resets a list policy down the hierarchy (Organization Policy docs)', () => {
    expect(gorgOutcome({ org: 'allow-eu', folder: 'none', moved: false })).toMatchObject({ folderAllows: 'Europe', shop: 1, analytics: 1, denied: 4, usVm: false })
    expect(gorgOutcome({ org: 'allow-eu', folder: 'merge', moved: false })).toMatchObject({ folderAllows: 'Europe, US', shop: 2, analytics: 1, denied: 3, usVm: true })
    expect(gorgOutcome({ org: 'deny-us', folder: 'merge', moved: false })).toMatchObject({ folderAllows: 'Nothing', shop: 0, analytics: 2, denied: 4 })
    expect(gorgOutcome({ org: 'deny-us', folder: 'replace', moved: true })).toMatchObject({ folderAllows: 'US', shop: 1, analytics: 1, denied: 4 })
    expect(gorgOutcome({ org: 'deny-us', folder: 'merge', moved: true }).denied).toBe(6)
    expect(gorgOutcome({ org: 'allow-eu', folder: 'reset', moved: false })).toMatchObject({ folderAllows: 'All locations', shop: 3, asia: 1 })
    expect(gorgOutcome({ org: 'none', folder: 'merge', moved: false })).toMatchObject({ folderAllows: 'US', analytics: 3 })
  })

  it('loses what is scoped inside the failed zone or region (Compute Engine resource scopes, regional MIG and regional disk docs)', () => {
    expect(gzoneEven(6, 3)).toEqual([2, 2, 2])
    expect(gzoneEven(7, 3)).toEqual([3, 2, 2])
    expect(gzoneOutcome({ vms: 'regional', data: 'zonal', outage: 'zone' })).toMatchObject({ running: 4, total: 6, reachable: 0, state: 'no data', answered: 0 })
    expect(gzoneOutcome({ vms: 'regional', data: 'regional', outage: 'zone' })).toMatchObject({ running: 4, reachable: 1, copies: 2, failover: true, answered: 100 })
    expect(gzoneOutcome({ vms: 'zonal', data: 'regional', outage: 'zone' })).toMatchObject({ running: 0, reachable: 1, state: 'down', answered: 0 })
    expect(gzoneOutcome({ vms: 'regional', data: 'regional', outage: 'region' })).toMatchObject({ running: 0, reachable: 0, state: 'down' })
    expect(gzoneOutcome({ vms: 'multi', data: 'regional', outage: 'region' })).toMatchObject({ running: 6, total: 12, reachable: 0, state: 'no data' })
    expect(gzoneOutcome({ vms: 'multi', data: 'multi', outage: 'region' })).toMatchObject({ running: 6, reachable: 1, unit: 'regions', answered: 100, lagging: true })
    expect(gzoneOutcome({ vms: 'multi', data: 'regional', outage: 'zone' }).running).toBe(10)
    expect(gzoneOutcome({ vms: 'regional', data: 'zonal', outage: 'none' })).toMatchObject({ running: 6, reachable: 1, state: 'serving' })
  })

  it('decides Cloud IAM requests in the documented stages: deny policies, then the union of allow policies (IAM policy types docs)', () => {
    expect(giamOutcome({ role: 'viewer', level: 'bucket', guard: 'none' })).toMatchObject({ allowed: 1, denied: 0, notGranted: 4, listed: 8, salaries: false })
    expect(giamOutcome({ role: 'viewer', level: 'project', guard: 'none' }).allowed).toBe(2)
    expect(giamOutcome({ role: 'viewer', level: 'folder', guard: 'none' })).toMatchObject({ allowed: 3, salaries: true })
    expect(giamOutcome({ role: 'viewer', level: 'folder', guard: 'deny' })).toMatchObject({ allowed: 2, denied: 1, salaries: false })
    expect(giamOutcome({ role: 'admin', level: 'folder', guard: 'deny' })).toMatchObject({ allowed: 4, denied: 1, notGranted: 0, listed: 113, deletes: true, policy: true })
    expect(giamOutcome({ role: 'admin', level: 'folder', guard: 'none' }).allowed).toBe(5)
    expect(giamOutcome({ role: 'admin', level: 'bucket', guard: 'none' })).toMatchObject({ allowed: 2, policy: false })
    expect(giamOutcome({ role: 'user', level: 'folder', guard: 'deny' })).toMatchObject({ allowed: 3, denied: 1, notGranted: 1, listed: 28 })
    expect(giamOutcome({ role: 'admin', level: 'folder', guard: 'condition' }).decisions.map((x) => x.d)).toEqual(['allow', 'condition-false', 'condition-false', 'condition-false', 'condition-false'])
  })

  it('applies the lowest priority number, lets a deny win a tie and denies unmatched ingress (Google Cloud VPC firewall docs)', () => {
    expect(gvpcOutcome({ tag: 'web', dbRule: true, denyPriority: 1500 })).toMatchObject({ allowed: 3, wanted: 2, sshOpen: true, webRules: 3 })
    expect(gvpcOutcome({ tag: 'web', dbRule: true, denyPriority: 1000 }).flows.map((f) => f.rule)).toEqual(['allow-https', 'allow-db-from-web', 'deny-ssh'])
    expect(gvpcOutcome({ tag: 'web', dbRule: true, denyPriority: 900 })).toMatchObject({ allowed: 2, sshOpen: false })
    expect(gvpcOutcome({ tag: 'web', dbRule: false, denyPriority: 1000 }).flows[1]).toMatchObject({ ok: false, rule: 'implied deny ingress', priority: null })
    expect(gvpcOutcome({ tag: 'frontend', dbRule: true, denyPriority: 1000 })).toMatchObject({ allowed: 0, wanted: 0, webRules: 2 })
    expect(gvpcOutcome({ tag: 'frontend', dbRule: true, denyPriority: 1100 }).flows.map((f) => f.ok)).toEqual([false, false, true])
  })

  it('live migrates standard VMs and gives a preempted Spot VM 30 or 150 seconds to save (Compute Engine docs)', () => {
    expect(gceOutcome({ vm: 'migrate', share: 40, notice: false })).toMatchObject({ migrated: 4, stopped: 0, lost: 0, working: 10, cost: 100, onHostMaintenance: 'MIGRATE' })
    expect(gceOutcome({ vm: 'terminate', share: 40, notice: false })).toMatchObject({ stopped: 4, window: 60, saved: 4, lost: 0, working: 6, automaticRestart: true })
    expect(gceOutcome({ vm: 'spot', share: 40, notice: false })).toMatchObject({ window: 30, saved: 0, lost: 48, working: 6, jobs: 18, cost: 40, automaticRestart: false })
    expect(gceOutcome({ vm: 'spot', share: 40, notice: true })).toMatchObject({ notice: 120, window: 150, saved: 4, lost: 0, working: 6 })
    expect(gceOutcome({ vm: 'spot', share: 70, notice: false }).lost).toBe(84)
    expect(gceOutcome({ vm: 'spot', share: 100, notice: true })).toMatchObject({ working: 0, jobs: 0, recovery: 'when capacity returns' })
    expect(gceOutcome({ vm: 'terminate', share: 40, notice: true }).window).toBe(60)
  })

  it('bills Standard nodes whole and Autopilot Pods by their raised requests (GKE pricing, Autopilot resource requests)', () => {
    expect(gkeReservedCpu(4)).toBe(80)
    expect(gkeAutopilotRequest(4000, 1024)).toEqual({ cpu: 4000, mem: 4096 })
    expect(gkeAutopilotRequest(20, 32)).toEqual({ cpu: 50, mem: 52 })
    expect(gkeAutopilotRequest(0, 0)).toEqual({ cpu: 500, mem: 2048 })
    expect(gkeOutcome({ autopilot: false, pod: 'small', replicas: 20 })).toMatchObject({ billedCpu: 12, requestedCpu: 5, unrequested: 58, cost: 0.402, other: 0.272, pending: 0, perNode: 15, holds: 45 })
    expect(gkeOutcome({ autopilot: true, pod: 'small', replicas: 20 })).toMatchObject({ billedCpu: 5, unrequested: 0, cost: 0.272, other: 0.402 })
    expect(gkeOutcome({ autopilot: true, pod: 'tiny', replicas: 20 })).toMatchObject({ billedPerPod: '50m, 52 MiB', billedCpu: 1, requestedCpu: 0.4, unrequested: 60, cost: 0.049 })
    expect(gkeOutcome({ autopilot: true, pod: 'tiny', replicas: 60 }).billedCpu).toBe(3)
    expect(gkeOutcome({ autopilot: true, pod: 'none', replicas: 20 })).toMatchObject({ billedPerPod: '500m, 2 GiB', billedCpu: 10, cost: 0.642 })
    expect(gkeOutcome({ autopilot: false, pod: 'small', replicas: 50 })).toMatchObject({ running: 45, pending: 5, cost: 0.402, other: 0.679 })
    expect(gkeOutcome({ autopilot: true, pod: 'small', replicas: 50 })).toMatchObject({ pending: 0, cost: 0.679, otherPending: 5 })
    expect(gkeOutcome({ autopilot: false, pod: 'none', replicas: 60 })).toMatchObject({ perNode: 110, pending: 0, requestedCpu: 0 })
  })

  it('sizes Cloud Run by concurrent requests per instance and refuses what the maximum cannot hold (Cloud Run autoscaling docs)', () => {
    expect(grunOutcome({ concurrency: 80, max: 100, rate: 600 })).toMatchObject({ inFlight: 300, wanted: 7, running: 7, slots: 560, use: 54, refused: 0, idle: 0 })
    expect(grunOutcome({ concurrency: 1, max: 100, rate: 600 })).toMatchObject({ wanted: 500, running: 100, served: 200, refused: 400 })
    expect(grunOutcome({ concurrency: 10, max: 100, rate: 600 })).toMatchObject({ wanted: 50, running: 50, use: 60, refused: 0 })
    expect(grunOutcome({ concurrency: 80, max: 3, rate: 600 })).toMatchObject({ wanted: 7, running: 3, use: 100, refused: 120 })
    expect(grunOutcome({ concurrency: 80, max: 3, rate: 800 }).refused).toBe(320)
    expect(grunOutcome({ concurrency: 80, max: 10, rate: 0 })).toMatchObject({ wanted: 0, running: 2, idle: 2, refused: 0 })
    expect(grunOutcome({ concurrency: 80, max: 100, rate: 50 })).toMatchObject({ wanted: 1, running: 2, idle: 1 })
  })

  it('drops, retries or dead-letters failed events as the Eventarc trigger is set (Cloud Run functions retry docs)', () => {
    expect(gfnSchedule(8)).toEqual([0, 10, 30, 70, 150, 310, 630, 1230])
    expect(gfnOutcome({ retry: 'off', fault: 'outage', idem: false })).toMatchObject({ tries: 1, lost: 400, completed: 0, duplicates: 0 })
    expect(gfnOutcome({ retry: 'on', fault: 'outage', idem: false })).toMatchObject({ tries: 4, lastAt: 70, deliveries: 1600, lost: 0, duplicates: 1200 })
    expect(gfnOutcome({ retry: 'on', fault: 'outage', idem: true }).duplicates).toBe(0)
    expect(gfnOutcome({ retry: 'on', fault: 'bug', idem: true })).toMatchObject({ tries: 149, failed: 2980, lost: 20, deadLettered: 0, state: 'discarded after 24 h' })
    expect(gfnOutcome({ retry: 'dlq', fault: 'bug', idem: false })).toMatchObject({ tries: 5, lastAt: 150, deadLettered: 20, lost: 0, duplicates: 80 })
    expect(gfnOutcome({ retry: 'off', fault: 'bug', idem: true }).lost).toBe(20)
  })

  it('bills cold classes for their minimum storage duration and for reads (Cloud Storage pricing, lifecycle docs)', () => {
    expect(gcsOutcome({ cls: 'coldline', keep: 30, reads: 'never' })).toMatchObject({ storage: 4, early: 8, billedDays: 90, bill: 12, cheapest: 'Nearline' })
    expect(gcsOutcome({ cls: 'nearline', keep: 30, reads: 'never' })).toMatchObject({ early: 0, bill: 10 })
    expect(gcsOutcome({ cls: 'nearline', keep: 30, reads: 'month' })).toMatchObject({ retrieval: 10, bill: 20, cheapest: 'Standard' })
    expect(gcsOutcome({ cls: 'archive', keep: 90, reads: 'never' })).toMatchObject({ early: 11, billedDays: 365 })
    expect(gcsOutcome({ cls: 'coldline', keep: 60, reads: 'never' })).toMatchObject({ early: 4, bill: 12, cheapest: 'Coldline' })
    expect(gcsOutcome({ cls: 'age', keep: 365, reads: 'new' })).toMatchObject({ early: 0, retrieval: 0, bill: 76.67, cheapest: 'By age' })
    expect(gcsOutcome({ cls: 'archive', keep: 365, reads: 'new' })).toMatchObject({ retrieval: 200, bill: 214.6 })
    expect(gcsOutcome({ cls: 'archive', keep: 365, reads: 'month' })).toMatchObject({ retrieval: 608.33, bill: 622.93, cheapest: 'Standard' })
    expect(gcsOutcome({ cls: 'archive', keep: 365, reads: 'quarter' }).cheapest).toBe('Coldline')
  })

  it('gives a disk the lower of its own limit and the VM limit (Persistent Disk performance docs)', () => {
    expect(gpdOutcome({ type: 'pd-balanced', size: 500, machine: 'n2-standard-4' })).toMatchObject({ diskIops: 6000, vmIops: 15000, iops: 6000, heldBy: 'disk size', short: 14000, diskThroughput: 280, throughput: 240, throughputHeldBy: 'VM limit' })
    expect(gpdOutcome({ type: 'pd-ssd', size: 500, machine: 'n2-standard-4' })).toMatchObject({ diskIops: 21000, iops: 15000, heldBy: 'VM limit', outOfReach: 6000, short: 5000 })
    expect(gpdOutcome({ type: 'pd-ssd', size: 500, machine: 'n2-standard-16' })).toMatchObject({ vmIops: 25000, iops: 21000, heldBy: 'disk size', short: 0, throughput: 480 })
    expect(gpdOutcome({ type: 'pd-ssd', size: 2000, machine: 'n2-standard-16' })).toMatchObject({ diskIops: 66000, iops: 25000, outOfReach: 41000, diskThroughput: 1200 })
    expect(gpdOutcome({ type: 'pd-balanced', size: 3000, machine: 'n2-standard-8' })).toMatchObject({ diskIops: 21000, iops: 15000, throughput: 800 })
    expect(gpdOutcome({ type: 'pd-balanced', size: 1000, machine: 'n2-standard-8' }).iops).toBe(9000)
    expect(gpdOutcome({ type: 'pd-standard', size: 1000, machine: 'n2-standard-64' })).toMatchObject({ diskIops: 750, vmIops: 7500, iops: 750, diskThroughput: 120 })
    expect(gpdOutcome({ type: 'pd-ssd', size: 4000, machine: 'n2-standard-64' })).toMatchObject({ diskIops: 100000, iops: 100000, heldBy: 'type maximum' })
  })

  it('sets the connection limit from memory and shares server connections per pooler (database flags and Managed Connection Pooling docs)', () => {
    expect([0.6, 1.7, 3.75, 6, 7.5, 16, 32, 64, 128].map(gsqlDefaultMaxConnections)).toEqual([25, 50, 100, 200, 400, 500, 600, 800, 1000])
    expect([2, 4, 8, 16, 64].map(gsqlPoolers)).toEqual([1, 1, 2, 4, 16])
    expect(gsqlOutcome({ machine: 'N-2', instances: 70, pooled: false })).toMatchObject({ limit: 500, clients: 700, server: 500, refused: 200, idle: 430, state: 'errors' })
    expect(gsqlOutcome({ machine: 'N-8', instances: 70, pooled: false })).toMatchObject({ limit: 800, refused: 0, idle: 630, state: 'normal replies' })
    expect(gsqlOutcome({ machine: 'N-2', instances: 70, pooled: true })).toMatchObject({ poolers: 1, server: 50, refused: 0, waiting: 20, state: 'slow replies' })
    expect(gsqlOutcome({ machine: 'N-8', instances: 70, pooled: true })).toMatchObject({ poolers: 2, server: 70, waiting: 0 })
    expect(gsqlOutcome({ machine: 'N-4', instances: 100, pooled: false }).refused).toBe(400)
    expect(gsqlOutcome({ machine: 'N-8', instances: 100, pooled: true })).toMatchObject({ server: 100, waiting: 0 })
  })

  it('sends an increasing key to one split and spreads UUID keys over every node (Spanner schema design docs)', () => {
    expect(gspanOutcome({ key: 'ts', rate: 10000, pu: 4000 })).toMatchObject({ nodes: 4, busy: 1, capacity: 3500, delayed: 6500, share: 100, idle: 3, cpu: 25, reason: 'MOVING_HOT_SPOT' })
    expect(gspanOutcome({ key: 'ts', rate: 10000, pu: 8000 })).toMatchObject({ delayed: 6500, idle: 7, cpu: 13, moreNodesHelp: false })
    expect(gspanOutcome({ key: 'uuid', rate: 10000, pu: 8000 })).toMatchObject({ busy: 8, perBusy: 1250, share: 12.5, delayed: 0, cpu: 36, reason: 'none' })
    expect(gspanOutcome({ key: 'shard', rate: 10000, pu: 8000 })).toMatchObject({ busy: 4, idle: 4, perBusy: 2500, delayed: 0 })
    expect(gspanOutcome({ key: 'shard', rate: 18000, pu: 8000 })).toMatchObject({ capacity: 14000, delayed: 4000, limit: '4 shards' })
    expect(gspanOutcome({ key: 'uuid', rate: 18000, pu: 4000 })).toMatchObject({ delayed: 4000, limit: 'compute capacity', moreNodesHelp: true })
    expect(gspanOutcome({ key: 'ts', rate: 2000, pu: 4000 }).delayed).toBe(0)
  })

  it('doubles accepted writes every 5 minutes and holds sequential patterns at 500 a second (Firestore best practices)', () => {
    expect(gfireOutcome({ ramp: 'once', key: 'spread', target: 4000 })).toMatchObject({ failStart: 3500, failLater: 0, minutes: 15, failedWrites: 2550000, entries: 10, bigtableNodes: 1 })
    expect(gfireOutcome({ ramp: 'double', key: 'spread', target: 4000 })).toMatchObject({ sentStart: 500, failStart: 0, minutes: 15, failedWrites: 0 })
    expect(gfireOutcome({ ramp: 'half', key: 'spread', target: 4000 })).toMatchObject({ failStart: 0, minutes: 30 })
    expect(gfireOutcome({ ramp: 'double', key: 'time', target: 4000 })).toMatchObject({ failStart: 0, failLater: 3500, minutes: null, entries: 12 })
    expect(gfireOutcome({ ramp: 'once', key: 'seq', target: 4000 })).toMatchObject({ failStart: 3500, failLater: 3500, minutes: null, bigtableHot: true })
    expect(gfireOutcome({ ramp: 'double', key: 'spread', target: 16000 })).toMatchObject({ minutes: 25, bigtableNodes: 2 })
    expect(gfireOutcome({ ramp: 'once', key: 'spread', target: 9000 }).failStart).toBe(8500)
  })

  it('keeps the keys on the Standard Tier and restores a Basic Tier instance from its last RDB snapshot (Memorystore for Redis docs)', () => {
    expect(gmemOutcome({ tier: 'basic', event: 'failure', rdb: 0 })).toMatchObject({ unavailable: 300, source: 'nothing', keysLost: 20000, hitAfter: 0, dbAfter: 4000, overAfter: 3000 })
    expect(gmemOutcome({ tier: 'basic', event: 'window', rdb: 0 })).toMatchObject({ reads: 800, keysLost: 20000, dbAfter: 800, overAfter: 0 })
    expect(gmemOutcome({ tier: 'basic', event: 'failure', rdb: 1 })).toMatchObject({ source: 'snapshot', keysLost: 500, hitAfter: 88, dbAfter: 490, overAfter: 0 })
    expect(gmemOutcome({ tier: 'basic', event: 'failure', rdb: 12 })).toMatchObject({ keysLost: 6000, dbAfter: 1480, overAfter: 480 })
    expect(gmemOutcome({ tier: 'standard', event: 'failure', rdb: 0 })).toMatchObject({ unavailable: 30, source: 'replica', keysLost: 0, nodes: 2, dbAfter: 400 })
    expect(gmemOutcome({ tier: 'standard', event: 'maintenance', rdb: 0 }).unavailable).toBe(15)
  })

  it('fills the closest region to its target, overflows to the next and overfills proportionally (Cloud Load Balancing docs)', () => {
    expect(glbOutcome({ users: 'even', instances: 5, scaler: 1 })).toMatchObject({ localPct: 100, moved: 0, above: 0, load: { us: 400, eu: 400, asia: 400 } })
    expect(glbOutcome({ users: 'europe', instances: 5, scaler: 1 })).toMatchObject({ localPct: 75, moved: 300, above: 0, load: { us: 500, eu: 500, asia: 200 } })
    expect(glbOutcome({ users: 'europe', instances: 5, scaler: 0 })).toMatchObject({ total: 1000, moved: 800, above: 200, overfill: 120, load: { us: 600, eu: 0, asia: 600 } })
    expect(glbOutcome({ users: 'europe', instances: 6, scaler: 0 })).toMatchObject({ above: 0, pct: { us: 100, eu: 0, asia: 100 } })
    expect(glbOutcome({ users: 'europe', instances: 6, scaler: 0.5 })).toMatchObject({ moved: 500, moves: [{ from: 'eu', to: 'us', rate: 400 }, { from: 'eu', to: 'asia', rate: 100 }] })
    expect(glbOutcome({ users: 'even', instances: 4, scaler: 0 }).overfill).toBe(150)
    expect(glbOutcome({ users: 'europe', instances: 8, scaler: 1 }).localPct).toBe(100)
  })

  it('answers from the longest matching private zone before public DNS (Cloud DNS name resolution order)', () => {
    expect(gdnsOutcome({ zone: 'wide', fwd: false, from: 'vpca' })).toMatchObject({ resolved: 1, nxdomain: 2, fromPrivate: 3, fromPublic: 0 })
    expect(gdnsOutcome({ zone: 'wide', fwd: false, from: 'vpca' }).answers[1]).toMatchObject({ name: 'www.example.com', by: 'private', answer: null })
    expect(gdnsOutcome({ zone: 'wide', fwd: true, from: 'vpca' }).answers[2]).toMatchObject({ by: 'forwarding', zone: 'corp.example.com', answer: '192.168.10.5' })
    expect(gdnsOutcome({ zone: 'narrow', fwd: true, from: 'vpca' })).toMatchObject({ resolved: 3, nxdomain: 0, fromPrivate: 1, forwarded: 1, fromPublic: 1 })
    expect(gdnsOutcome({ zone: 'narrow', fwd: false, from: 'vpca' }).resolved).toBe(2)
    expect(gdnsOutcome({ zone: 'none', fwd: true, from: 'vpca' }).answers[0]).toMatchObject({ by: 'public', answer: '203.0.113.20' })
    for (const from of ['vpcb', 'internet'] as const) expect(gdnsOutcome({ zone: 'narrow', fwd: true, from })).toMatchObject({ resolved: 2, zones: 0, fromPublic: 3 })
  })

  it('stores by cache mode and revalidates once per TTL (Cloud CDN caching docs)', () => {
    expect(gcdnOutcome({ mode: 'CACHE_ALL_STATIC', ttl: 3600, headers: false })).toMatchObject({ imageTtl: 3600, apiTtl: 60, pageTtl: null, hitRatio: 95, revalidations: 6, origin: 106, leaked: 0 })
    expect(gcdnOutcome({ mode: 'CACHE_ALL_STATIC', ttl: 600, headers: false })).toMatchObject({ revalidations: 31, origin: 131 })
    expect(gcdnOutcome({ mode: 'CACHE_ALL_STATIC', ttl: 60, headers: true })).toMatchObject({ imageTtl: 3600, origin: 106 })
    expect(gcdnOutcome({ mode: 'USE_ORIGIN_HEADERS', ttl: 3600, headers: false })).toMatchObject({ imageTtl: null, served: 400, hitRatio: 20, origin: 1601 })
    expect(gcdnOutcome({ mode: 'USE_ORIGIN_HEADERS', ttl: 60, headers: true })).toMatchObject({ imageTtl: 3600, hitRatio: 95, origin: 106 })
    expect(gcdnOutcome({ mode: 'FORCE_CACHE_ALL', ttl: 3600, headers: true })).toMatchObject({ apiTtl: 3600, pageTtl: 3600, hitRatio: 100, origin: 5, leaked: 100 })
    expect(gcdnOutcome({ mode: 'FORCE_CACHE_ALL', ttl: 60, headers: false })).toMatchObject({ imageTtl: 60, origin: 301, leaked: 100 })
  })

  it('copies every message to each subscription, shares one subscription among its subscribers, and holds an ordered key behind a stuck message (Pub/Sub docs)', () => {
    expect(gtopicOutcome({ subs: 1, workers: 1, mode: 'off' })).toMatchObject({ copies: 900, perSubscriber: 900, growth: 600, held: 0, oldest: 'growing' })
    expect(gtopicOutcome({ subs: 2, workers: 1, mode: 'off' })).toMatchObject({ copies: 1800, growth: 600 })
    expect(gtopicOutcome({ subs: 2, workers: 3, mode: 'off' })).toMatchObject({ copies: 1800, perSubscriber: 300, growth: 0, oldest: 'steady' })
    expect(gtopicOutcome({ subs: 3, workers: 2, mode: 'offstuck' })).toMatchObject({ growth: 300, held: 0, ordered: false })
    expect(gtopicOutcome({ subs: 1, workers: 3, mode: 'offstuck' })).toMatchObject({ growth: 0, held: 0, oldest: 'growing' })
    expect(gtopicOutcome({ subs: 1, workers: 3, mode: 'on' })).toMatchObject({ ordered: true, growth: 0, held: 0, oldest: 'steady' })
    expect(gtopicOutcome({ subs: 2, workers: 3, mode: 'onstuck' })).toMatchObject({ perKey: 15, held: 15, flowing: 885, perSubscriber: 295, growth: 15, oldest: 'growing' })
    expect(gtopicOutcome({ subs: 1, workers: 1, mode: 'onstuck' })).toMatchObject({ held: 15, processed: 300, growth: 600 })
  })

  it('bills the selected columns in the scanned partitions, whatever the LIMIT (BigQuery cost docs)', () => {
    expect(gbqOutcome({ cols: 'all', filter: 'none', limit: true })).toMatchObject({ columns: 8, partitions: 90, gib: 2880, tib: 2.8125, cost: 17.58, freeRuns: 0 })
    expect(gbqOutcome({ cols: 'all', filter: 'none', limit: false }).gib).toBe(2880)
    expect(gbqOutcome({ cols: 'three', filter: 'none', limit: true })).toMatchObject({ columns: 3, gibPerDay: 4, gib: 360, cost: 2.2 })
    expect(gbqOutcome({ cols: 'three', filter: 'arith', limit: true })).toMatchObject({ partitions: 90, pruned: 0, gib: 360, wasted: true })
    expect(gbqOutcome({ cols: 'three', filter: 'week', limit: true })).toMatchObject({ partitions: 7, pruned: 83, gib: 28, bytes: 30064771072, cost: 0.17, freeRuns: 36 })
    expect(gbqOutcome({ cols: 'nopayload', filter: 'week', limit: true }).gib).toBe(140)
    expect(gbqOutcome({ cols: 'all', filter: 'day', limit: false })).toMatchObject({ gib: 32, cost: 0.2, rows: 'all matching' })
  })

  it('lets each sink decide alone and hides excluded errors from log-based alerts (Cloud Logging docs)', () => {
    expect(gmonOutcome({ exclude: 'none', retention: 30, archive: false })).toMatchObject({ stored: 20, excluded: 0, charge: 275, errorDays: 30, logAlert: true })
    expect(gmonOutcome({ exclude: 'debug', retention: 30, archive: false })).toMatchObject({ stored: 5, excluded: 15, charge: 50, logAlert: true })
    expect(gmonOutcome({ exclude: 'app', retention: 30, archive: false })).toMatchObject({ stored: 0, charge: 0, errorDays: 0, metricAlert: true, logAlert: false })
    expect(gmonOutcome({ exclude: 'debug', retention: 90, archive: true })).toMatchObject({ archived: 20, errorDays: 90, retentionCharge: 3, charge: 53 })
    expect(gmonOutcome({ exclude: 'debug', retention: 130, archive: true }).charge).toBe(55)
    expect(gmonOutcome({ exclude: 'none', retention: 10, archive: false })).toMatchObject({ charge: 275, errorDays: 10 })
    expect(gmonOutcome({ exclude: 'app', retention: 90, archive: true })).toMatchObject({ archived: 20, logAlert: false })
  })

  it('inherits a lock down the scopes, blocks a whole group delete for one locked resource, and blocks POST under ReadOnly only (Azure locks docs)', () => {
    expect(azsubOutcome({ scope: 'none', lock: 'CanNotDelete', op: 'delete-rg' })).toMatchObject({ blocked: false, deleted: 4, groupLeft: 0, blockedOps: 0 })
    expect(azsubOutcome({ scope: 'storage', lock: 'CanNotDelete', op: 'delete-rg' })).toMatchObject({ blocked: true, deleted: 0, groupLeft: 4, groupLock: 'None', storageLock: 'CanNotDelete' })
    expect(azsubOutcome({ scope: 'sub', lock: 'CanNotDelete', op: 'listkeys' })).toMatchObject({ blocked: false, blockedOps: 2, groupLock: 'CanNotDelete (inherited)' })
    expect(azsubOutcome({ scope: 'sub', lock: 'ReadOnly', op: 'listkeys' })).toMatchObject({ blocked: true, blockedOps: 4, method: 'POST' })
    expect(azsubOutcome({ scope: 'rg', lock: 'ReadOnly', op: 'blob' })).toMatchObject({ blocked: false, plane: 'data' })
    expect(azsubOutcome({ scope: 'mg', lock: 'ReadOnly', op: 'delete-rg' })).toMatchObject({ placed: false, refused: true, blocked: false, deleted: 4 })
    expect(azsubOutcome({ scope: 'rg', lock: 'CanNotDelete', op: 'update' }).blocked).toBe(false)
    expect(azsubOutcome({ scope: 'none', lock: 'ReadOnly', op: 'delete-sa' })).toMatchObject({ deleted: 1, groupLeft: 3 })
  })

  it('loses what shares the failed rack or zone: zonal, nonzonal, availability set or across zones (Azure availability zone, availability set and VM SLA docs)', () => {
    expect(azzonePlacement({ model: 'set', vms: 6, fault: 'none' }).map((v) => v.fd)).toEqual([0, 1, 2, 0, 1, 2])
    expect(azzonePlacement({ model: 'set', vms: 6, fault: 'none' }).map((v) => v.ud)).toEqual([0, 1, 2, 3, 4, 0])
    expect(azzonePlacement({ model: 'zones', vms: 4, fault: 'none' }).map((v) => v.zone)).toEqual([1, 2, 3, 1])
    expect(azzoneOutcome({ model: 'zonal', vms: 3, fault: 'zone' })).toMatchObject({ serving: 0, down: 3, sla: 0, zonesUsed: 1 })
    expect(azzoneOutcome({ model: 'zones', vms: 3, fault: 'zone' })).toMatchObject({ serving: 2, down: 1, sla: 99.99, zonesUsed: 3, capacity: 67 })
    expect(azzoneOutcome({ model: 'set', vms: 3, fault: 'zone' })).toMatchObject({ serving: 0, sla: 99.95, faultDomains: 3 })
    expect(azzoneOutcome({ model: 'set', vms: 3, fault: 'rack' })).toMatchObject({ serving: 2, down: 1 })
    expect(azzoneOutcome({ model: 'set', vms: 6, fault: 'rack' })).toMatchObject({ serving: 4, down: 2, updateDomains: 5 })
    expect(azzoneOutcome({ model: 'regional', vms: 4, fault: 'zone' })).toMatchObject({ serving: 0, sla: 0 })
    expect(azzoneOutcome({ model: 'zones', vms: 1, fault: 'zone' })).toMatchObject({ serving: 0, sla: 0 })
    expect(azzoneOutcome({ model: 'zones', vms: 6, fault: 'none' })).toMatchObject({ serving: 6, down: 0, capacity: 100 })
  })

  it('processes NSG rules lowest priority first, the subnet NSG before the NIC NSG, and needs both to allow (Azure NSG docs)', () => {
    expect(azvnetOutcome({ nic: 'defaults', denyAll: false, priority: 4000 })).toMatchObject({ wanted: 1, allowed: 1, httpsChecked: 4, sshOpen: false })
    expect(azvnetOutcome({ nic: 'defaults', denyAll: false, priority: 4000 }).flows.map((f) => `${f.at}:${f.rule}`)).toEqual(['nic:DenyAllInbound', 'nic:AllowVNetInBound', 'subnet:DenyAllInbound'])
    expect(azvnetOutcome({ nic: 'none', denyAll: false, priority: 4000 })).toMatchObject({ wanted: 2, httpsChecked: 1 })
    expect(azvnetOutcome({ nic: 'https', denyAll: false, priority: 4000 })).toMatchObject({ wanted: 2, httpsChecked: 2 })
    expect(azvnetOutcome({ nic: 'none', denyAll: true, priority: 4000 }).flows[1]).toMatchObject({ ok: false, at: 'subnet', rule: 'Deny-Everything', priority: 4000 })
    expect(azvnetOutcome({ nic: 'https', denyAll: true, priority: 400 })).toMatchObject({ wanted: 1, customRules: 2 })
    expect(azvnetOutcome({ nic: 'none', denyAll: true, priority: 200 })).toMatchObject({ wanted: 0, allowed: 0, httpsChecked: 1 })
  })

  it('skips or trims a scale-in that would trigger a scale-out, within inclusive limits (Azure Monitor autoscale docs)', () => {
    expect(azvmOutcome({ scaleIn: 30, step: 1, max: 10 })).toMatchObject({ peakN: 8, peakCpu: 65, dropped: 0, quietN: 5, quietCpu: 30, scaleIns: 3, skipped: 0, adjusted: 0 })
    expect(azvmOutcome({ scaleIn: 60, step: 1, max: 10 })).toMatchObject({ quietN: 3, quietCpu: 50, skipped: 30, blockedEstimate: 75, log: 'Flapping' })
    expect(azvmOutcome({ scaleIn: 45, step: 1, max: 10 })).toMatchObject({ quietN: 3, skipped: 0, adjusted: 0 })
    expect(azvmOutcome({ scaleIn: 45, step: 3, max: 10 })).toMatchObject({ quietN: 3, skipped: 0, adjusted: 1, quietMinutes: 10, log: 'FlappingOccurred' })
    expect(azvmOutcome({ scaleIn: 30, step: 1, max: 4 })).toMatchObject({ peakN: 4, peakCpu: 100, dropped: 120, quietN: 4 })
    expect(azvmOutcome({ scaleIn: 45, step: 1, max: 4 }).quietN).toBe(3)
    expect(azvmOutcome({ scaleIn: 30, step: 1, max: 10 }).events.slice(0, 2).map((e) => [e.t, e.to])).toEqual([[5, 5], [10, 8]])
  })

  it('warms the source slot before switching routing and swaps settings not marked sticky (App Service deployment slot docs)', () => {
    expect(azappOutcome({ release: 'custom', sticky: true, load: 20 })).toMatchObject({ cold: 0, warmed: 3, prodDb: 'orders-prod', wrongDb: 0, applied: 1 })
    expect(azappOutcome({ release: 'direct', sticky: true, load: 20 })).toMatchObject({ cold: 9000, window: 30, warmed: 0, prodDb: 'orders-prod' })
    expect(azappOutcome({ release: 'root', sticky: true, load: 20 })).toMatchObject({ cold: 6000, window: 20, warmed: 3 })
    expect(azappOutcome({ release: 'custom', sticky: false, load: 20 })).toMatchObject({ cold: 0, prodDb: 'orders-staging', stagingDb: 'orders-prod', wrongDb: 300, applied: 0 })
    expect(azappOutcome({ release: 'direct', sticky: false, load: 20 }).prodDb).toBe('orders-prod')
    expect(azappOutcome({ release: 'root', sticky: true, load: 40 }).cold).toBe(12000)
    expect(azappOutcome({ release: 'root', sticky: true, load: 0 }).cold).toBe(0)
  })

  it('bounds an execution by the plan timeout and an HTTP response by 230 seconds (Azure Functions hosting docs)', () => {
    expect(azfnOutcome({ plan: 'consumption', minutes: 8, design: 'http' })).toMatchObject({ wait: 230, cutOff: true, timeout: 5, timedOut: 1, received: 0 })
    expect(azfnOutcome({ plan: 'consumption', minutes: 8, design: 'queue' })).toMatchObject({ wait: 0, executions: 5, retries: 4, poison: 1, computeMinutes: 25, received: 0 })
    expect(azfnOutcome({ plan: 'consumption', minutes: 8, design: 'raised' })).toMatchObject({ timeout: 10, executions: 1, timedOut: 0, received: 1 })
    expect(azfnOutcome({ plan: 'consumption', minutes: 20, design: 'raised' })).toMatchObject({ timeout: 10, timedOut: 5, computeMinutes: 50 })
    expect(azfnOutcome({ plan: 'flex', minutes: 20, design: 'raised' })).toMatchObject({ timeout: 60, timedOut: 0, computeMinutes: 20, warm: 0 })
    expect(azfnOutcome({ plan: 'premium', minutes: 5, design: 'http' })).toMatchObject({ wait: 230, timedOut: 0, received: 0, warm: 1 })
    expect(azfnOutcome({ plan: 'flex', minutes: 3, design: 'http' })).toMatchObject({ wait: 180, response: '200 OK', received: 1 })
  })

  it('surges 1 node by default, rounds a percentage up and fails a drain the PDB will not allow (AKS rolling upgrade, PDB troubleshooting docs)', () => {
    expect(aksSurgeNodes('1', 6)).toBe(1)
    expect(aksSurgeNodes('33%', 6)).toBe(2)
    expect(aksSurgeNodes('33%', 10)).toBe(4)
    expect(aksSurgeNodes('100%', 6)).toBe(6)
    expect(aksSurgeNodes('5', 3)).toBe(3)
    expect(aksOutcome({ surge: '1', pdb: true, replicas: 4 })).toMatchObject({ surgeNodes: 1, batches: 6, minutes: 60, peakNodes: 7, allowed: 2, minReady: 3, status: 'Succeeded' })
    expect(aksOutcome({ surge: '33%', pdb: true, replicas: 4 })).toMatchObject({ surgeNodes: 2, batches: 3, minutes: 30, peakNodes: 8, minReady: 2 })
    expect(aksOutcome({ surge: '100%', pdb: false, replicas: 4 })).toMatchObject({ surgeNodes: 6, minutes: 10, peakNodes: 12, allowed: null, minReady: 0 })
    expect(aksOutcome({ surge: '100%', pdb: true, replicas: 4 }).minReady).toBe(2)
    expect(aksOutcome({ surge: '1', pdb: true, replicas: 2 })).toMatchObject({ allowed: 0, status: 'UpgradeFailed', minutes: 30, upgraded: 0, minReady: 2 })
    expect(aksOutcome({ surge: '1', pdb: true, replicas: 3 })).toMatchObject({ allowed: 1, status: 'Succeeded', minReady: 2 })
  })

  it('scales a Container Apps queue worker by ceil(queue / messageCount) in doubling steps and waits 300 s to scale in (Container Apps scaling docs)', () => {
    expect(acaOutcome({ target: 5, min: 0, max: 10 })).toMatchObject({ firstDesired: 600, capped: true, peak: 10, firstWait: 50, drained: 401, back: 690, coldStarts: 10, replicaSeconds: 6090, idle: 0, done: 3000 })
    expect(acaOutcome({ target: 5, min: 0, max: 10 }).polls.slice(0, 4).map((x) => x.replicas)).toEqual([1, 4, 8, 10])
    expect(acaOutcome({ target: 5, min: 0, max: 30 })).toMatchObject({ peak: 30, drained: 241, back: 540, replicaSeconds: 11850 })
    expect(acaOutcome({ target: 5, min: 0, max: 30 }).polls.slice(0, 5).map((x) => x.replicas)).toEqual([1, 4, 8, 16, 30])
    expect(acaOutcome({ target: 500, min: 0, max: 30 })).toMatchObject({ firstDesired: 6, capped: false, peak: 6, drained: 630, replicaSeconds: 3630 })
    expect(acaOutcome({ target: 5, min: 1, max: 10 })).toMatchObject({ firstWait: 0, idle: 1, drained: 369, back: 660, coldStarts: 9 })
    expect(acaOutcome({ target: 500, min: 1, max: 10 }).peak).toBe(6)
    expect(acaOutcome({ target: 5, min: 3, max: 10 }).polls[0].replicas).toBe(6)
  })

  it('keeps Archive offline until rehydrated and charges the rest of its 180 days on Set Blob Tier (Azure access tiers, rehydration docs)', () => {
    expect(azblobOutcome({ policy: 'archive', day: 120, rehydrate: 'tier-standard' })).toMatchObject({ tier: 'Archive', daysInTier: 30, wait: 15, earlyDays: 150, rearchived: true, copies: 1 })
    expect(azblobOutcome({ policy: 'archive', day: 120, rehydrate: 'tier-high' })).toMatchObject({ wait: 1, earlyDays: 150 })
    expect(azblobOutcome({ policy: 'archive', day: 120, rehydrate: 'copy-high' })).toMatchObject({ wait: 1, earlyDays: 0, rearchived: false, copies: 2 })
    expect(azblobOutcome({ policy: 'cold', day: 120, rehydrate: 'copy-high' })).toMatchObject({ tier: 'Cold', wait: 0, earlyDays: 0, op: 'Get Blob' })
    expect(azblobOutcome({ policy: 'archive', day: 90, rehydrate: 'tier-high' })).toMatchObject({ tier: 'Cool', wait: 0 })
    expect(azblobOutcome({ policy: 'archive', day: 270, rehydrate: 'tier-standard' })).toMatchObject({ daysInTier: 180, earlyDays: 0, rearchived: true })
    expect(azblobOutcome({ policy: 'none', day: 360, rehydrate: 'tier-standard' })).toMatchObject({ tier: 'Hot', wait: 0 })
  })

  it('fails over by policy and grace period, and only the listener follows the primary (Azure SQL failover group docs)', () => {
    expect(azsqlOutcome({ policy: 'automatic', grace: 1, target: 'server' })).toMatchObject({ failoverAt: 60, downtime: 150, lost: 600 })
    expect(azsqlOutcome({ policy: 'automatic', grace: 1, target: 'listener' })).toMatchObject({ failoverAt: 60, downtime: 61.5, lost: 600, pointsTo: 'West US' })
    expect(azsqlOutcome({ policy: 'automatic', grace: 2, target: 'listener' }).downtime).toBe(121.5)
    expect(azsqlOutcome({ policy: 'automatic', grace: 3, target: 'listener' })).toMatchObject({ failoverAt: null, downtime: 150, lost: 0, pointsTo: 'East US' })
    expect(azsqlOutcome({ policy: 'manual', grace: 3, target: 'listener' })).toMatchObject({ failoverAt: 15, downtime: 16.5, lost: 600 })
    expect(azsqlOutcome({ policy: 'manual', grace: 1, target: 'server' })).toMatchObject({ downtime: 150, oldPrimaryRole: 'secondary' })
  })

  it('divides RU/s evenly over physical partitions of 10,000 and rate limits a hot key (Azure Cosmos DB partitioning docs)', () => {
    expect(cosmosOutcome({ key: 'tenant', ru: 30000, hot: 60 })).toMatchObject({ partitions: 3, budget: 10000, p1Load: 14667, otherLoad: 2667, limited: 467, p1Normalized: 100, otherNormalized: 27 })
    expect(cosmosOutcome({ key: 'tenant', ru: 60000, hot: 60 })).toMatchObject({ partitions: 6, limited: 333, used: 28, neverFits: true })
    expect(cosmosOutcome({ key: 'tenantUser', ru: 30000, hot: 60 })).toMatchObject({ p1Load: 6667, limited: 0 })
    expect(cosmosOutcome({ key: 'tenantUser', ru: 25000, hot: 60 })).toMatchObject({ budget: 8333, p1Normalized: 80, limited: 0 })
    expect(cosmosOutcome({ key: 'tenant', ru: 40000, hot: 50 }).limited).toBe(250)
    expect(cosmosOutcome({ key: 'tenant', ru: 30000, hot: 70 }).overStorage).toBe(true)
  })

  it('reserves 10% twice, evicts only TTL keys under volatile-lru and refuses writes when none is left (Azure Cache for Redis memory docs)', () => {
    expect(azredisOutcome({ reserve: 10, policy: 'volatile-lru', ttl: 10 })).toMatchObject({ reserved: 5.3, frag: 5.3, limit: 42.4, excess: 7.6, evictable: 5, evicted: 5, refused: 2.6, oom: true, usedPct: 80 })
    expect(azredisOutcome({ reserve: 10, policy: 'volatile-lru', ttl: 30 })).toMatchObject({ evicted: 7.6, refused: 0, oom: false })
    expect(azredisOutcome({ reserve: 30, policy: 'volatile-lru', ttl: 30 })).toMatchObject({ reserved: 15.9, limit: 31.8, excess: 18.2, evicted: 15, refused: 3.2, usedPct: 60 })
    expect(azredisOutcome({ reserve: 30, policy: 'allkeys-lru', ttl: 30 })).toMatchObject({ evicted: 18.2, refused: 0, noTtlEvicted: 12.74 })
    expect(azredisOutcome({ reserve: 20, policy: 'volatile-lru', ttl: 10 })).toMatchObject({ limit: 37.1, refused: 7.9 })
    expect(azredisOutcome({ reserve: 10, policy: 'volatile-lru', ttl: 0 }).refused).toBe(azredisOutcome({ reserve: 10, policy: 'noeviction', ttl: 50 }).refused)
    expect(azredisOutcome({ reserve: 5, policy: 'volatile-lru', ttl: 10 }).reserved).toBe(5.3)
    expect(azredisOutcome({ reserve: 60, policy: 'volatile-lru', ttl: 100 })).toMatchObject({ limit: 15.9, evicted: 34.1, refused: 0 })
  })

  it('reads two replicas at strong and bounded staleness, throttles writes past T and gives sessions their own writes (Cosmos DB consistency docs)', () => {
    expect(azconsOutcome({ level: 'session', lag: 120, bound: 300 })).toMatchObject({ otherLag: 120, sessionLag: 0, readRU: 1, retried: true, held: 0 })
    expect(azconsOutcome({ level: 'bounded', lag: 120, bound: 300 })).toMatchObject({ readRU: 2, readsPerSecond: 5000, sessionLag: 120, held: 0 })
    expect(azconsOutcome({ level: 'bounded', lag: 600, bound: 300 })).toMatchObject({ held: 50, otherLag: 300, rpo: 300 })
    expect(azconsOutcome({ level: 'bounded', lag: 600, bound: 900 })).toMatchObject({ held: 0, otherLag: 600, rpo: 900 })
    expect(azconsOutcome({ level: 'strong', lag: 0, bound: 300 })).toMatchObject({ writeP99: 146, readRU: 2, otherLag: 0, rpo: 0, held: 0 })
    expect(azconsOutcome({ level: 'strong', lag: 120, bound: 300 }).held).toBe(50)
    expect(azconsOutcome({ level: 'eventual', lag: 240, bound: 300 })).toMatchObject({ sessionLag: 240, readsPerSecond: 10000, rpo: 900 })
    expect(azconsOutcome({ level: 'bounded', lag: 780, bound: 500 }).otherLag).toBe(500)
  })

  it('routes by URL path only at layer 7 and leaves a burst above capacity until new gateway instances arrive (Microsoft Learn)', () => {
    expect(azlbOutcome({ front: 'agw', min: 2, burst: 1 })).toMatchObject({ before: 2, after: 2, overScaling: 0, wrongPool: 0, videoPool: 300, webPool: 700, reserved: 20 })
    expect(azlbOutcome({ front: 'agw', min: 2, burst: 3 })).toMatchObject({ before: 2, after: 6, added: 4, overScaling: 2000, overAfter: 0, videoPool: 900 })
    expect(azlbOutcome({ front: 'agw', min: 6, burst: 3 })).toMatchObject({ before: 6, after: 6, overScaling: 0, reserved: 60 })
    expect(azlbOutcome({ front: 'lb', min: 6, burst: 3 })).toMatchObject({ overScaling: 0, hashed: 3000, wrongPool: 900, videoPool: 0, webPool: 3000, reserved: 0 })
    expect(azlbOutcome({ front: 'agw', min: 3, burst: 6 })).toMatchObject({ before: 3, after: 10, overScaling: 4500, overAfter: 1000 })
    expect(azlbOutcome({ front: 'agw', min: 0, burst: 1 })).toMatchObject({ before: 2, reserved: 0 })
    expect(azlbOutcome({ front: 'agw', min: 10, burst: 6 })).toMatchObject({ overScaling: 1000, overAfter: 1000, reserved: 100 })
  })

  it('keeps healthy origins, then the top priority, then those within the latency sensitivity, split by weight (Azure Front Door docs)', () => {
    expect(afdOutcome({ sens: 0, fail: 'none', interval: 30 })).toMatchObject({ weu: 100, neu: 0, eus: 0, detect: 0, errorsBefore: 0, probes: 200 })
    expect(afdOutcome({ sens: 30, fail: 'none', interval: 30 })).toMatchObject({ weu: 30, neu: 70, eus: 0, range: 45 })
    expect(afdOutcome({ sens: 10, fail: 'none', interval: 30 })).toMatchObject({ weu: 100, neu: 0 })
    expect(afdOutcome({ sens: 30, fail: 'weu', interval: 30 })).toMatchObject({ weu: 0, neu: 100, eus: 0, detect: 90, errorsBefore: 16200 })
    expect(afdOutcome({ sens: 30, fail: 'europe', interval: 30 })).toMatchObject({ eus: 100, detect: 90, recover: 90, errorsBefore: 54000, errorRate: 0 })
    expect(afdOutcome({ sens: 30, fail: 'europe', interval: 10 })).toMatchObject({ detect: 30, errorsBefore: 18000, probes: 600 })
    expect(afdOutcome({ sens: 50, fail: 'all', interval: 30 })).toMatchObject({ weu: 33, neu: 33, eus: 33, allDown: true, errorRate: 100 })
    expect(afdOutcome({ sens: 20, fail: 'none', interval: 60 })).toMatchObject({ weu: 30, probes: 100 })
  })

  it('empties an alias when its public IP is deleted while a plain record dangles until removed (Azure DNS alias records docs)', () => {
    expect(azdnsOutcome({ record: 'static', ttl: 3600, cleanup: 1440 })).toMatchObject({ servedMin: 1440, windowMin: 1500, toOld: 30000, toStranger: 29400, failed: 600, dangling: true })
    expect(azdnsOutcome({ record: 'alias', ttl: 3600, cleanup: 1440 })).toMatchObject({ servedMin: 1, windowMin: 61, toStranger: 620, answer: 'empty record set', dangling: false })
    expect(azdnsOutcome({ record: 'alias', ttl: 300, cleanup: 1440 })).toMatchObject({ windowMin: 6, toOld: 120, toStranger: 0 })
    expect(azdnsOutcome({ record: 'static', ttl: 300, cleanup: 60 })).toMatchObject({ windowMin: 65, toStranger: 700 })
    expect(azdnsOutcome({ record: 'static', ttl: 3600, cleanup: 60 }).toStranger).toBe(1800)
    expect(azdnsOutcome({ record: 'alias', ttl: 60, cleanup: 10080 })).toMatchObject({ windowMin: 2, toStranger: 0 })
  })

  it('drops a resend whose MessageId is still in the window and lets later or re-identified copies through (Service Bus duplicate detection docs)', () => {
    expect(azsbOutcome({ mode: 'orderid', window: 10, resend: 8 })).toMatchObject({ chargedTwice: 0, dropped: 300, history: 12000 })
    expect(azsbOutcome({ mode: 'orderid', window: 10, resend: 13 })).toMatchObject({ chargedTwice: 180, dropped: 120, expired: 180 })
    expect(azsbOutcome({ mode: 'orderid', window: 20, resend: 13 })).toMatchObject({ chargedTwice: 0, history: 24000 })
    expect(azsbOutcome({ mode: 'guid', window: 20, resend: 13 })).toMatchObject({ chargedTwice: 300, dropped: 0 })
    expect(azsbOutcome({ mode: 'off', window: 10, resend: 8 })).toMatchObject({ chargedTwice: 300, history: 0 })
    expect(azsbOutcome({ mode: 'orderid', window: 5, resend: 9 }).chargedTwice).toBe(240)
  })

  it('throttles ingress beyond the throughput units and idles processors beyond the partitions (Event Hubs scalability docs)', () => {
    expect(azehOutcome({ tus: '2', partitions: 8, processors: 4 })).toMatchObject({ tus: 2, accepted: 2000, throttled: 2000, idle: 0, behind: 0, expireHours: null })
    expect(azehOutcome({ tus: 'auto', partitions: 8, processors: 4 })).toMatchObject({ tus: 4, throttled: 0, processed: 2400, behind: 1600, expireHours: 2.5 })
    expect(azehOutcome({ tus: 'auto', partitions: 8, processors: 8 })).toMatchObject({ active: 8, processed: 4000, behind: 0, alerts: 20 })
    expect(azehOutcome({ tus: 'auto', partitions: 4, processors: 8 })).toMatchObject({ active: 4, idle: 4, behind: 1600, partitionLimited: true })
    expect(azehOutcome({ tus: '1', partitions: 8, processors: 4 }).throttled).toBe(3000)
    expect(azehOutcome({ tus: '4', partitions: 32, processors: 16 })).toMatchObject({ throttled: 0, idle: 0, behind: 0 })
  })

  it('fires later from logs than metrics and notifies once only when stateful (Azure Monitor alerts docs)', () => {
    expect(azmonOutcome({ signal: 'metric', freq: 1, resolve: true })).toMatchObject({ detect: 2, notices: 2, resolveAfterFix: 18 })
    expect(azmonOutcome({ signal: 'logs', freq: 1, resolve: true })).toMatchObject({ detect: 6, quiet: 10, resolveAfterFix: 29 })
    expect(azmonOutcome({ signal: 'logs', freq: 1, resolve: false })).toMatchObject({ notices: 44, exact: true, resolvedAt: 0 })
    expect(azmonOutcome({ signal: 'logs', freq: 10, resolve: false })).toMatchObject({ detect: 15, notices: 4, checksPerHour: 6 })
    expect(azmonOutcome({ signal: 'logs', freq: 5, resolve: true })).toMatchObject({ detect: 10, resolveAfterFix: 30 })
    expect(azmonOutcome({ signal: 'metric', freq: 1, resolve: false })).toMatchObject({ notices: 44, fewest: 8, exact: false })
    expect(azmonOutcome({ signal: 'metric', freq: 10, resolve: true })).toMatchObject({ detect: 11, quiet: 30, resolveAfterFix: 41 })
  })

  it('leaves, deletes or detaches what the template omits by mode and stack, and stops at what-if (ARM deployment modes, what-if and deployment stacks docs)', () => {
    expect(bicepOutcome({ mode: 'incremental', remove: true, whatif: false })).toMatchObject({ storageChange: 'Ignore', logsChange: 'Ignore', deleted: 0, orphaned: 1, mistakes: 0, created: 1, modified: 1, untouched: 3 })
    expect(bicepOutcome({ mode: 'complete', remove: true, whatif: false })).toMatchObject({ storageChange: 'Delete', logsChange: 'Delete', deleted: 2, orphaned: 0, mistakes: 1, untouched: 1, result: 'Succeeded' })
    expect(bicepOutcome({ mode: 'complete', remove: true, whatif: true })).toMatchObject({ previewDeletes: 2, result: 'Cancelled at what-if', deleted: 0, mistakes: 0, created: 0, untouched: 4 })
    expect(bicepOutcome({ mode: 'complete', remove: false, whatif: false })).toMatchObject({ deleted: 1, mistakes: 1 })
    expect(bicepOutcome({ mode: 'detach', remove: true, whatif: false })).toMatchObject({ storageChange: 'Detach', deleted: 0, orphaned: 1, mistakes: 0 })
    expect(bicepOutcome({ mode: 'delete', remove: true, whatif: true })).toMatchObject({ storageChange: 'Delete', logsChange: 'not in stack', previewDeletes: 1, deleted: 1, orphaned: 0, mistakes: 0, result: 'Succeeded' })
    expect(bicepOutcome({ mode: 'delete', remove: false, whatif: false })).toMatchObject({ deleted: 0, orphaned: 0 })
  })

  it('caps striped Premium SSDs at the VM size\'s uncached IOPS limit and at the disks\' own (Azure VM and disk performance docs)', () => {
    expect(azdiskOutcome({ vm: 'D4s_v3', size: 'P30', disks: 4 })).toMatchObject({ diskTotal: 20000, vmLimit: 6400, delivered: 6400, cappedBy: 'VM limit', aboveVm: 13600, vmPct: 100, diskPct: 32, short: 11600 })
    expect(azdiskOutcome({ vm: 'D16s_v3', size: 'P30', disks: 4 })).toMatchObject({ delivered: 18000, cappedBy: 'target met', vmPct: 70, diskPct: 90, short: 0 })
    expect(azdiskOutcome({ vm: 'D16s_v3', size: 'P20', disks: 4 })).toMatchObject({ diskTotal: 9200, delivered: 9200, cappedBy: 'disk limits', diskPct: 100 })
    expect(azdiskOutcome({ vm: 'D16s_v3', size: 'P20', disks: 8 })).toMatchObject({ diskTotal: 18400, delivered: 18000, attached: 8, refused: 0 })
    expect(azdiskOutcome({ vm: 'D8s_v3', size: 'P30', disks: 4 })).toMatchObject({ delivered: 12800, aboveVm: 7200 })
    expect(azdiskOutcome({ vm: 'D2s_v3', size: 'P30', disks: 8 })).toMatchObject({ attached: 4, refused: 4, delivered: 3200 })
    expect(azdiskOutcome({ vm: 'D2s_v3', size: 'P30', disks: 1 }).delivered).toBe(3200)
    expect(azdiskOutcome({ vm: 'D16s_v3', size: 'P40', disks: 2 }).diskTotal).toBe(azdiskOutcome({ vm: 'D16s_v3', size: 'P50', disks: 2 }).diskTotal)
  })

  it('keeps Actions apart from DataActions and lets listKeys reach data until Shared Key is disallowed (Azure RBAC role definitions docs)', () => {
    expect(azrbacOutcome({ role: 'contributor', scope: 'subscription', sharedKey: true })).toMatchObject({ allowed: 4, control: 2, viaKey: 2, viaEntra: 0, payroll: true, deletes: true, assigns: false })
    expect(azrbacOutcome({ role: 'contributor', scope: 'subscription', sharedKey: false })).toMatchObject({ allowed: 2, viaKey: 0, report: 'denied', payroll: false, deletes: true })
    expect(azrbacOutcome({ role: 'blobreader', scope: 'subscription', sharedKey: false })).toMatchObject({ allowed: 2, control: 0, viaEntra: 2, payroll: true })
    expect(azrbacOutcome({ role: 'blobreader', scope: 'account', sharedKey: true })).toMatchObject({ allowed: 1, viaEntra: 1, payroll: false, report: 'via Entra ID' })
    expect(azrbacOutcome({ role: 'owner', scope: 'group', sharedKey: false })).toMatchObject({ allowed: 3, control: 3, assigns: true, payroll: false })
    expect(azrbacOutcome({ role: 'owner', scope: 'subscription', sharedKey: true }).allowed).toBe(5)
    expect(azrbacOutcome({ role: 'owner', scope: 'account', sharedKey: true })).toMatchObject({ allowed: 3, assigns: false })
    expect(azrbacOutcome({ role: 'reader', scope: 'subscription', sharedKey: true })).toMatchObject({ allowed: 1, viaKey: 0, report: 'denied' })
    expect(azrbacOutcome({ role: 'contributor', scope: 'group', sharedKey: true }).decisions.map((x) => x.d)).toEqual(['allow', 'allow-key', 'allow', 'out-of-scope', 'not-actions'])
  })

  it('routes by longest prefix and needs reply rules in a stateless ACL (Amazon VPC docs)', () => {
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: true }).completed).toBe(3)
    expect(vpcOutcome({ route: 'igw', publicIp: false, nacl: true }).completed).toBe(1)
    expect(vpcOutcome({ route: 'nat', publicIp: false, nacl: true }).flows.map((f) => f.ok)).toEqual([false, true, true])
    expect(vpcOutcome({ route: 'igw', publicIp: true, nacl: false }).completed).toBe(0)
    expect(vpcOutcome({ route: 'none', publicIp: true, nacl: true }).route).toBeNull()
  })
})
