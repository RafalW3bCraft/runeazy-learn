import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import { webDeliveryScenario, serializationRecord, grpcQueriesStarted, encodeVarint, serializeValues, graphqlResolution, rpcDelivery, webhookEffects, videoSegment, webDeliveryReading, asyncPolls, ASYNC_ACCEPT, idTokenCheck, edgeLatency, WEB_DELIVERY_TOPICS } from '@runeazy/learn-engine/sim/scenarios/webDelivery'
import { SUBJECTS } from '../src/lib/explore'
import type { Trip } from '@runeazy/learn-engine/sim/types'

/** Runs one topic's scenario for some seconds and returns every trip it sent and every log line it wrote. */
function runTopic(topic: Parameters<typeof webDeliveryScenario>[0], params: Record<string, unknown>, seconds = 6) {
  const scenario = webDeliveryScenario(topic)
  const lesson = getLesson(topic)!
  const state = scenario.init(lesson.scene, {})
  const trips: Trip[] = [], logs: string[] = []
  const ctx = { scene: lesson.scene, params: { ...controlDefaults(lesson.scene.sim), ...params }, failed: new Set<string>(), time: 0, traffic: 1,
    flow: () => 0, rand: () => 0.5, emit: (t: Trip) => trips.push(t), log: (node: string, text: string) => logs.push(`${node}: ${text}`), print: () => {} }
  for (let t = 0; t < seconds * 20; t++) scenario.tick(state, ctx as never, 0.05)
  const stats = scenario.stats!(state, ctx as never)
  return { trips, logs, stats, hops: new Set(trips.map((trip) => trip.hops.join('>'))), ids: new Set(lesson.scene.nodes.map((n) => n.id)) }
}

describe('web protocols and edge delivery', () => {
  it('writes the documented packed integer-array byte sequences', () => {
    expect(encodeVarint(0)).toEqual([0])
    expect(encodeVarint(150)).toEqual([0x96, 0x01])
    expect(Array.from(serializeValues(4, 150, 'protobuf'))).toEqual([10, 8, 150, 1, 150, 1, 150, 1, 150, 1])
    expect(Array.from(serializeValues(4, 150, 'avro'))).toEqual([8, 172, 2, 172, 2, 172, 2, 172, 2, 0])
    expect(new TextDecoder().decode(serializeValues(4, 150, 'json'))).toBe('{"values":[150,150,150,150]}')
    expect(serializeValues(4, 128, 'protobuf').length).toBeGreaterThan(serializeValues(4, 127, 'protobuf').length)
  })
  it('sends serialized records through Kafka and asks the registry only for Avro, once', () => {
    expect(serializationRecord(4, 150, 'avro')).toEqual({ payload: 10, header: 5, record: 15 })
    const json = runTopic('serialization', { format: 'json' })
    expect([...json.hops]).toEqual(['producer>broker', 'broker>consumer'])
    expect(json.stats.find((s) => s.label === 'Wire bytes')?.num).toBe(28)
    const avro = runTopic('serialization', { format: 'avro' })
    expect(avro.trips.filter((t) => t.hops.includes('registry')).map((t) => t.hops.join('>'))).toEqual(['producer>registry', 'consumer>registry'])
    expect(avro.stats.find((s) => s.label === 'Record value')?.num).toBe(15)
    for (const trip of [...json.trips, ...avro.trips]) for (const hop of trip.hops) expect(json.ids.has(hop), hop).toBe(true)
    expect(avro.logs.some((line) => line.includes('schema 7 cached'))).toBe(true)
  })
  it('sends one author query per post, or one batch through DataLoader', () => {
    const naive = runTopic('graphql', { users: 4, batch: false }, 4)
    expect(naive.trips.filter((t) => t.hops.join('>') === 'server>db')).toHaveLength(5)
    expect(naive.trips.some((t) => t.hops.includes('loader'))).toBe(false)
    const batched = runTopic('graphql', { users: 4, batch: true }, 4)
    expect(batched.trips.filter((t) => t.hops.join('>') === 'server>loader')).toHaveLength(4)
    expect(batched.trips.filter((t) => t.hops.includes('db')).map((t) => t.hops.join('>'))).toEqual(['server>db', 'loader>db'])
    expect(batched.stats.find((s) => s.label === 'Database round trips')?.num).toBe(2)
    for (const trip of [...naive.trips, ...batched.trips]) for (const hop of trip.hops) expect(naive.ids.has(hop), hop).toBe(true)
  })
  it('batches resolver work while preserving all author keys', () => {
    expect(graphqlResolution(4, false).trips).toBe(5)
    expect(graphqlResolution(4, true)).toEqual({ trips: 2, authorKeys: ['author-0', 'author-1', 'author-2', 'author-3'] })
    expect(graphqlResolution(8, false).trips).toBe(9)
  })
  it('preserves partial stream delivery with a final deadline error', () => {
    expect(rpcDelivery(4, 80, 250, false)).toEqual({ delivered: 0, status: 'DEADLINE_EXCEEDED' })
    expect(rpcDelivery(4, 80, 250, true)).toEqual({ delivered: 3, status: 'DEADLINE_EXCEEDED' })
    expect(rpcDelivery(4, 80, 320, false)).toEqual({ delivered: 4, status: 'OK' })
  })
  it('streams finished items before the deadline cancels the call, and cancels the last query', () => {
    expect(grpcQueriesStarted(4, 80, 250)).toBe(4)
    const unary = runTopic('grpc-protobuf', {}, 9)
    expect(unary.trips.some((t) => t.hops.join('>') === 'server>proxy>client')).toBe(false)
    expect(unary.trips.filter((t) => t.color === '#ef4444').map((t) => t.hops.join('>'))).toEqual(['client>proxy>server'])
    expect(unary.trips.filter((t) => t.hops.join('>') === 'server>db' && t.dropAt === 1)).toHaveLength(1)
    const streaming = runTopic('grpc-protobuf', { stream: true }, 9)
    expect(streaming.trips.filter((t) => t.hops.join('>') === 'server>proxy>client').map((t) => t.tag)).toEqual(['item 1', 'item 2', 'item 3'])
    const ok = runTopic('grpc-protobuf', { deadline: 400 }, 10)
    expect(ok.trips.filter((t) => t.hops.join('>') === 'server>proxy>client').map((t) => t.tag)).toEqual(['4 items, OK'])
    expect(ok.stats.find((s) => s.label === 'Status')?.value).toBe('OK')
    for (const trip of [...unary.trips, ...streaming.trips]) for (const hop of trip.hops) expect(unary.ids.has(hop), hop).toBe(true)
  })
  it('verifies before applying effects and deduplicates repeated event IDs', () => {
    expect(webhookEffects(3, false, true)).toBe(3)
    expect(webhookEffects(3, true, true)).toBe(1)
    expect(webhookEffects(3, false, false)).toBe(0)
  })
  it('ships once per Stripe event only when event ids are kept, and rejects a bad signature at the endpoint', () => {
    const ship = (r: ReturnType<typeof runTopic>) => r.trips.filter((t) => t.hops.join('>') === 'receiver>queue>worker').length
    const plain = runTopic('webhooks', {}, 12)
    expect(ship(plain)).toBe(3)
    expect(plain.stats.find((s) => s.label === 'Shipments per order')?.num).toBe(3)
    const kept = runTopic('webhooks', { dedupe: true }, 12)
    expect(ship(kept)).toBe(1)
    expect(kept.trips.filter((t) => t.hops.join('>') === 'receiver>dedupe').map((t) => t.backTag)).toEqual(['INSERT 0 1', 'INSERT 0 0', 'INSERT 0 0'])
    const forged = runTopic('webhooks', { signature: false }, 12)
    expect(ship(forged)).toBe(0)
    expect(forged.trips.every((t) => t.dropAt === 1 && t.hops.join('>') === 'stripe>receiver')).toBe(true)
    for (const trip of [...plain.trips, ...kept.trips]) for (const hop of trip.hops) expect(plain.ids.has(hop), hop).toBe(true)
  })
  it('rejects each illustrated OIDC claim mismatch', () => {
    expect(webDeliveryReading('oauth-oidc', {}).value).toBe(1)
    for (const key of ['issuer', 'audience', 'nonce']) expect(webDeliveryReading('oauth-oidc', { [key]: false }).value).toBe(0)
    expect(idTokenCheck(false, false, true).failed).toBe('iss')
  })
  it('signs in through Keycloak and creates a session only when the ID token checks out', () => {
    const good = runTopic('oauth-oidc', {}, 26)
    expect(good.trips.slice(0, 6).map((t) => t.hops.join('>'))).toEqual(['browser>app', 'app>browser', 'browser>keycloak', 'keycloak>browser', 'browser>app', 'app>keycloak'])
    expect(good.trips.filter((t) => t.hops.join('>') === 'app>sessions')).toHaveLength(1)
    expect(good.trips.filter((t) => t.hops.join('>') === 'orders>keycloak')).toHaveLength(1)
    const bad = runTopic('oauth-oidc', { audience: false }, 18)
    expect(bad.trips.some((t) => t.hops.includes('sessions') || t.hops.includes('orders'))).toBe(false)
    expect(bad.trips.filter((t) => t.color === '#ef4444').map((t) => t.tag)).toEqual(['401 bad aud'])
    for (const trip of [...good.trips, ...bad.trips]) for (const hop of trip.hops) expect(good.ids.has(hop), hop).toBe(true)
  })
  it('charges every database query the edge-to-database round trip, unless the Worker runs near the data', () => {
    expect(webDeliveryReading('edge-compute', { calls: 0 }).value).toBe(5)
    expect(webDeliveryReading('edge-compute', {}).value).toBe(85)
    expect(webDeliveryReading('edge-compute', { calls: 3 }).value).toBe(245)
    expect(webDeliveryReading('edge-compute', { edge: false, calls: 3 }).value).toBe(91)
    expect(edgeLatency(false, 3, 80).longHops).toBe(1)
    const edge = runTopic('edge-compute', { calls: 3 }, 12)
    expect(edge.trips.filter((t) => t.hops.join('>') === 'edge>db')).toHaveLength(3)
    expect(edge.trips.some((t) => t.hops.includes('near'))).toBe(false)
    const placed = runTopic('edge-compute', { calls: 3, edge: false }, 12)
    expect(placed.trips.filter((t) => t.hops.join('>') === 'near>db')).toHaveLength(3)
    expect(placed.trips.filter((t) => t.hops.join('>') === 'edge>db')).toHaveLength(0)
    for (const trip of [...edge.trips, ...placed.trips]) for (const hop of trip.hops) expect(edge.ids.has(hop), hop).toBe(true)
  })
  it('uses playable buffer and bandwidth headroom for one 6-second media segment', () => {
    expect(videoSegment(2, 4, false, 6)).toEqual({ bitrate: 4, download: 12, stall: 6 })
    expect(videoSegment(2, 4, true, 6)).toEqual({ bitrate: 1, download: 3, stall: 0 })
    expect(videoSegment(1, 8, false, 6).stall).toBe(42)
    expect(videoSegment(2, 4, false, 12).stall).toBe(0)
  })
  it('fetches the playlist once, fills the edge cache once, then streams segments from the edge', () => {
    const run = runTopic('video-streaming', {}, 30)
    expect(run.trips.filter((t) => t.hops.join('>') === 'cdn>origin>storage')).toHaveLength(1)
    expect(run.trips.filter((t) => t.tag === 'master.m3u8')).toHaveLength(1)
    const segments = run.trips.filter((t) => t.hops.join('>') === 'cdn>player')
    expect(segments.length).toBeGreaterThanOrEqual(2)
    expect(segments.every((t) => t.color === '#fb923c' && t.tag === '3.00 MB')).toBe(true)
    const abr = runTopic('video-streaming', { adaptive: true }, 12)
    expect(abr.trips.filter((t) => t.hops.join('>') === 'cdn>player').every((t) => t.color === '#34d399' && t.tag === '0.75 MB')).toBe(true)
    for (const trip of [...run.trips, ...abr.trips]) for (const hop of trip.hops) expect(run.ids.has(hop), hop).toBe(true)
  })
  it('opens all eight topics from the System Design map and fulfills every experiment through the engine', () => {
    const items = SUBJECTS.find((s) => s.id === 'system-design')!.levels.flatMap((l) => l.items)
    for (const id of WEB_DELIVERY_TOPICS) {
      expect(items).toContain(id)
      const lesson = getLesson(id)!
      for (const [i, experiment] of lesson.experiments!.entries()) {
        const first = lesson.tries![i]![0]
        const params = { ...controlDefaults(lesson.scene.sim), ...('set' in first ? first.set : {}) }
        const engine = new SimEngine(lesson.scene, 7)
        for (let tick = 0; tick < 400; tick++) engine.step(.05, { params, failed: [], mission: null })
        const stats = engine.drain().stats
        for (const target of experiment.expect ?? []) {
          const value = stats.find((s) => s.label === target.stat)?.num
          expect(value, `${id} experiment ${i}`).toBeDefined()
          if (target.goes === 'zero') expect(value).toBe(0)
          if (target.goes === 'above') expect(value).toBeGreaterThan(target.value!)
          if (target.goes === 'below') expect(value).toBeLessThan(target.value!)
        }
      }
    }
  })
  it('starts status polling one Retry-After after the 202 and restarts a changed workload', () => {
    expect(asyncPolls(6, 2)).toEqual({ polls: 3, running: 2, seenAt: 6, lag: 0 })
    expect(asyncPolls(6, 8)).toEqual({ polls: 1, running: 0, seenAt: 8, lag: 2 })
    const lesson = getLesson('async-apis')!
    const engine = new SimEngine(lesson.scene, 7)
    const params = { ...controlDefaults(lesson.scene.sim), poll: 4 }
    const advance = (seconds: number, settings = params) => {
      for (let tick = 0; tick < seconds * 20; tick++) engine.step(.05, { params: settings, failed: [], mission: null })
      return engine.drain().stats.find((s) => s.label === 'Status polls')?.num
    }
    expect(advance(ASYNC_ACCEPT + 1)).toBe(0)
    expect(advance(4)).toBe(1)
    expect(advance(4)).toBe(2)
    expect(advance(1, { ...params, poll: 2 })).toBe(0)
  })
  it('answers 202, polls the job row and fetches the file from the bucket once it is done', () => {
    const run = runTopic('async-apis', {}, 20)
    expect(run.trips.filter((t) => t.hops.join('>') === 'client>api>jobs').map((t) => t.backTag)).toEqual(['200 running', '200 running', '303 See Other'])
    expect(run.trips.find((t) => t.hops.join('>') === 'api>client')?.tag).toBe('202 /jobs/42')
    expect(run.trips.filter((t) => t.hops.join('>') === 'client>results')).toHaveLength(1)
    for (const trip of run.trips) for (const hop of trip.hops) expect(run.ids.has(hop), hop).toBe(true)
  })
})
