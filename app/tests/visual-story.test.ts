import { describe, expect, it } from 'vitest'
import { EXPLAINERS, SPECS } from '../src/ui/explain/registry'
import { PLAN150, systemDesignLessonId } from '../src/lib/plan150'
import { CASE_TOPICS } from '../src/lib/casebook'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { getLesson } from '@runeazy/learn-content/lessons'
import { gridAt, slotsAt, timelineAt } from '../src/ui/explain/state'
import { markText } from '@runeazy/learn-content/lessons/explain/spec'
import { bloomFixture, evictionKey, evictionTrace, httpCacheTimeline } from '@runeazy/learn-engine/sim/scenarios/cacheMechanisms'
import { boardPoint, connection, storyAt, type StoryboardSpec } from '@runeazy/learn-content/lessons/explain/storyboardModel'
import { storyProblems } from '../src/ui/explain/storyboard/validate'

function overview(topic: string): StoryboardSpec {
  const spec = SPECS[topic].find(idea => idea.idea === 'overview')
  if (spec?.kind !== 'storyboard') throw new Error(`Missing interactive overview for ${topic}`)
  return spec
}

describe('visual storyboards', () => {
  it('uses one view per Whole Systems idea and makes important outcome boundaries observable', () => {
    for (const [id] of PLAN150.whole) {
      const topic = systemDesignLessonId(id)
      const lesson = getLesson(topic)
      if (!lesson) throw new Error(`Missing Whole Systems topic ${topic}`)
      expect(Object.keys(EXPLAINERS[topic]).sort(), topic).toEqual(ideasOf(lesson).map(idea => idea.id).sort())
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }

    const payment = overview('design-payment-system')
    expect(storyAt(payment, 1).result?.value).toBe('Pending confirmation')
    expect(storyAt(payment, 2).states?.processor?.text).toBe('pay_9001 captured')
    expect(storyAt(payment, 3).result?.value).toBe('Paid')

    const sync = SPECS['design-file-sync'].find(idea => idea.idea === 'only-changed-blocks-travel')
    if (sync?.kind !== 'slots') throw new Error('File sync needs the old and new block positions')
    const { rows, event } = slotsAt(sync, 2)
    const before = [...rows.old1, ...rows.old2].map(markText)
    const after = [...rows.new1, ...rows.new2].map(markText)
    expect(after.filter((chunk, index) => chunk !== before[index])).toHaveLength(3)
    expect(event).toMatchObject({ t: 'Uploaded 12 MiB', tone: 'ok' })
  })

  it('uses one view per Operations idea and shows distinct operational outcomes', () => {
    for (const [id] of PLAN150.run) {
      const topic = systemDesignLessonId(id)
      const lesson = getLesson(topic)
      if (!lesson) throw new Error(`Missing Operations topic ${topic}`)
      expect(Object.keys(EXPLAINERS[topic]).sort(), topic).toEqual(ideasOf(lesson).map(idea => idea.id).sort())
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }

    // Six pods with their own Vault leases: revoking the leaked one locks out one pod, five keep working.
    const rotation = overview('secrets-management')
    expect(rotation.steps.slice(1).map(step => step.result?.value)).toEqual(['6', '1', '5'])

    const transport = overview('encryption')
    expect(storyAt(transport, 1).result?.value).toBe('1')
    expect(storyAt(transport, 2).result?.value).toBe('0')

    const incident = SPECS['incidents-postmortems'].find(idea => idea.idea === 'overview')
    if (incident?.kind !== 'timeline') throw new Error('Incident response needs elapsed time')
    expect(incident.setup.unit).toBe('min')
    expect(timelineAt(incident, 3).events).toEqual(expect.arrayContaining([
      expect.objectContaining({ lane: 'response', at: 13, to: 18, label: 'Rollback' }),
      expect.objectContaining({ lane: 'impact', at: 18, label: 'Recovered' }),
      expect.objectContaining({ lane: 'response', at: 33, label: 'Resolved' }),
    ]))
  })

  it('uses one view per Agreement idea and shows the outcome of a split or coordinator failure', () => {
    const topics = [...PLAN150.agree, ...CASE_TOPICS.filter(([, , module]) => module === 'agree')]
    for (const [id] of topics) {
      const topic = systemDesignLessonId(id)
      const lesson = getLesson(topic)
      if (!lesson) throw new Error(`Missing Agreement topic ${topic}`)
      expect(Object.keys(EXPLAINERS[topic]).sort(), topic).toEqual(ideasOf(lesson).map(idea => idea.id).sort())
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }

    const cap = overview('cap-theorem')
    expect(cap.setup.comparison).toBeUndefined()
    expect(storyAt(cap, 2).result?.value).toBe('Refused')
    expect(storyAt(cap, 3).states?.left?.text).toBe('3 seats')
    expect(storyAt(cap, 3).states?.right?.text).toBe('4 seats')

    const commit = overview('two-phase-commit')
    expect(storyAt(commit, 1).result?.value).toBe('3')
    expect(storyAt(commit, 3).moves?.map(move => move.to)).toEqual(['a', 'b', 'c'])
    expect(storyAt(commit, 3).result?.value).toBe('0')
  })

  it('uses one view per Queues idea and connects retries to visible outcomes', () => {
    for (const [id] of PLAN150.queues) {
      const topic = systemDesignLessonId(id)
      const lesson = getLesson(topic)
      if (!lesson) throw new Error(`Missing Queues topic ${topic}`)
      expect(Object.keys(EXPLAINERS[topic]).sort(), topic).toEqual(ideasOf(lesson).map(idea => idea.id).sort())
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }

    const dedup = overview('ordering-dedup')
    expect(storyAt(dedup, 2).moves?.[0].label).toBe('retry seq 3')
    expect(storyAt(dedup, 3).result?.value).toBe('0')

    const lag = SPECS['kafka-partitions'].find(idea => idea.idea === 'lag-is-log-end-minus-committed')
    if (lag?.kind !== 'grid') throw new Error('Lag needs committed and log-end offsets by partition')
    expect([0, 1, 2, 3].map(step => gridAt(lag, step).cells[0].map(markText))).toEqual([
      ['48,200', '48,200', '0'], ['50,700', '51,200', '500'], ['51,700', '51,800', '100'], ['54,200', '54,200', '0'],
    ])

    const output = SPECS['stream-processing'].find(idea => idea.idea === 'exactly-once-at-the-output')
    if (output?.kind !== 'storyboard') throw new Error('Output needs to show when Billing can see the result')
    expect(output.steps.map(step => step.result?.value)).toEqual(['0', '0', '0', '1'])
  })

  it('uses one view for each Data idea and distinguishes WAL flush from replay', () => {
    const topics = [...PLAN150.data, ...CASE_TOPICS.filter(([, , module]) => module === 'data')]
    for (const [id] of topics) {
      const topic = systemDesignLessonId(id)
      const lesson = getLesson(topic)
      if (!lesson) throw new Error(`Missing Data topic ${topic}`)
      expect(Object.keys(EXPLAINERS[topic]).sort(), topic).toEqual(ideasOf(lesson).map(idea => idea.id).sort())
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }

    const replication = overview('replication')
    expect(storyAt(replication, 2).result?.value).toBe('May return the old address')
    expect(storyAt(replication, 3).moves?.[0]).toMatchObject({ from: 'standby', to: 'app' })

    const recovery = SPECS['pg-use-backups-and-point-in-time-recovery'].find(idea => idea.idea === 'overview')
    if (recovery?.kind !== 'timeline') throw new Error('Recovery needs a record timeline')
    expect(timelineAt(recovery, 3).events).toEqual(expect.arrayContaining([
      expect.objectContaining({ lane: 'shop', at: 14, label: 'DROP orders' }),
      expect.objectContaining({ lane: 'restore', at: 2, to: 14, label: 'replay 1,201' }),
      expect.objectContaining({ lane: 'restore', at: 14, label: 'paused 14:00' }),
    ]))
  })

  it('shows both Edge cache paths through Next alone', () => {
    const dns = overview('dns')
    expect(dns.setup.surface).toBe('diagram')
    expect(dns.setup.parts.map(part => part.shape)).toEqual(['browser', 'lookup', 'service'])
    expect(dns.setup.comparison).toBeUndefined()
    expect(storyAt(dns, 1).moves).toHaveLength(2)
    expect(storyAt(dns, 1).result?.value).toBe('1')
    expect(storyAt(dns, 4).moves?.map(move => move.to)).toEqual(['origin'])
    expect(storyAt(dns, 4).result?.value).toBe('0')

    const cdn = overview('cdn')
    expect(cdn.setup.comparison).toBeUndefined()
    expect(storyAt(cdn, 1).moves?.map(move => move.to)).toEqual(['origin', 'edge'])
    expect(storyAt(cdn, 3).moves?.map(move => move.to)).toEqual(['edge', 'user'])
    expect(storyAt(cdn, 3).result?.value).toBe('1')
  })

  it('uses one visual across Edge ideas and forwards both peer copies through the SFU', () => {
    for (const topic of ['dns', 'cdn', 'ddos-waf', 'anycast-gslb', 'edge-compute', 'video-streaming', 'internet-routing-bgp', 'realtime-media']) {
      expect(Object.values(EXPLAINERS[topic]).every(idea => idea.singleView), topic).toBe(true)
    }
    const media = overview('realtime-media')
    expect(storyAt(media, 2).moves?.map(move => [move.from, move.to])).toEqual([['sfu', 'bob'], ['sfu', 'carol']])
    const video = SPECS['video-streaming'].find(idea => idea.idea === 'overview')
    if (video?.kind !== 'timeline') throw new Error('The segment and stall need a time axis')
    expect(video.steps[1].events?.[0]).toMatchObject({ at: 6, to: 12, label: 'Stalled' })
    expect(video.steps[3].events?.[1]).toMatchObject({ at: 3, label: '3 s download' })
  })

  it('makes retries and the two hardware outcomes observable', () => {
    const queue = overview('message-queues')
    expect(queue.setup.comparison).toBeUndefined()
    expect(storyAt(queue, 4).states?.worker.text).toBe('Disconnected')
    expect(storyAt(queue, 5).moves?.[0].label).toBe('Redeliver job 1042')
    expect(storyAt(queue, 5).result).toEqual(storyAt(queue, 4).result)
    const gpu = overview('gpu-memory-bandwidth')
    expect(storyAt(gpu, 2, true).result?.value).toBe('4.34 µs')
    const fleet = SPECS['cloud-build-firmware-and-hardware-failures'].find(idea => idea.idea === 'overview')
    if (fleet?.kind !== 'timeline') throw new Error('The defective core and its detection need a time axis')
    expect(fleet.steps[2].events?.[0]).toMatchObject({ at: 15, label: 'mismatch' })
  })

  it('catches bad part references in an alternate beat', () => {
    const bad = structuredClone(overview('gpu-memory-bandwidth'))
    bad.setup.comparison!.beats[3].moves = [{ from: 'memory', to: 'missing', label: 'Read tensors' }]
    expect(storyProblems(bad)).toContain('beat 3 (comparison) has an invalid movement from memory to missing')
  })

  it('guides Web exchanges through authored flat storyboards', () => {
    for (const id of ['client-server', 'apis-rest', 'cookies-sessions', 'webhooks', 'oauth-oidc']) {
      const spec = overview(id)
      expect(spec.setup.surface, id).toBe('diagram')
      expect(spec.setup.comparison, id).toBeUndefined()
    }
    const cookies = overview('cookies-sessions')
    expect(storyAt(cookies, 3).moves?.map(m => [m.from, m.to])).toEqual([['s', 'db'], ['db', 's'], ['s', 'b']])
    const oauth = overview('oauth-oidc')
    expect(storyAt(oauth, 3).moves?.map(m => [m.from, m.to])).toEqual([['app', 'sessions'], ['app', 'browser']])
  })

  it('keeps Front Door routing separate from session state and rollback separate from verification', () => {
    const sticky = overview('sticky-sessions')
    expect(storyAt(sticky, 3).moves?.map(move => move.to)).toEqual(['web1'])
    expect(storyAt(sticky, 3).result?.value).toBe('6 of 6')
    expect(storyAt(sticky, 4).moves?.map(move => move.to)).toEqual(['web2'])
    expect(storyAt(sticky, 4).result?.value).toBe('0 of 6')
    expect(storyAt(sticky, 5).moves?.map(move => move.to)).toEqual(['web2', 'redis'])
    expect(storyAt(sticky, 5).result?.value).toBe('6 of 6')

    const deploy = overview('safe-deploys')
    expect(storyAt(deploy, 2).result?.value).toBe('40 percentage points')
    expect(storyAt(deploy, 3).moves?.map(move => move.to)).toEqual(['bal', 'old'])
    expect(storyAt(deploy, 3).result?.value).toBe('0%')
    expect(storyAt(deploy, 4).result?.value).toBe('0 of 100')
    expect(deploy.setup.comparison).toBeUndefined()
  })

  it('shows one authored view throughout Servers and tracks pool and workflow recovery', () => {
    for (const topic of [...PLAN150.servers.map(([id]) => id), 'cluster-scheduling']) {
      const ideas = Object.values(EXPLAINERS[topic])
      expect(ideas.length, topic).toBeGreaterThan(0)
      expect(ideas.every(idea => idea.singleView), topic).toBe(true)
    }
    const pods = SPECS['containers-kubernetes'].find(idea => idea.idea === 'overview')
    if (pods?.kind !== 'slots') throw new Error('Pod placement needs to show capacity by node')
    expect(slotsAt(pods, 3).unavailable).toEqual(['n1'])
    expect(slotsAt(pods, 3).rows.n2).toHaveLength(2)
    expect(slotsAt(pods, 4).unavailable).toEqual(['n1', 'n2'])
    expect(slotsAt(pods, 4).rows.pending).toHaveLength(2)

    const pool = overview('connection-pooling')
    expect(storyAt(pool, 1).result?.value).toBe('15')
    expect(storyAt(pool, 3).states?.pool.text).toBe('5 open, 5 leased')
    expect(storyAt(pool, 3).result?.value).toBe('80 ms')
    expect(storyAt(pool, 4).result?.value).toBe('10')

    const workflow = overview('workflow-engines')
    expect(storyAt(workflow, 2).states?.history.text).toBe('No charge result')
    expect(storyAt(workflow, 3).moves?.[0].label).toBe('Retry ChargeCard')
    expect(storyAt(workflow, 3).result?.value).toBe('1')
    expect(storyAt(workflow, 4).result?.value).toBe('2')
  })

  it('matches the Caching overviews to the existing HTTP, Bloom and eviction examples', () => {
    for (const [topic] of PLAN150.cache) {
      const ideas = Object.values(EXPLAINERS[topic])
      expect(ideas.length, topic).toBeGreaterThan(0)
      expect(ideas.every(idea => idea.singleView), topic).toBe(true)
    }

    // The overview draws six visits under max-age=60 with a deploy at 10 s: the answers row matches the timeline.
    const http = SPECS['http-caching'].find(idea => idea.idea === 'overview')
    if (http?.kind !== 'grid') throw new Error('HTTP caching should show its visits as a timeline')
    const answers = (http.steps.at(-1)?.cells ?? [])[3].map(cell => markText(cell))
    expect(answers).toEqual(httpCacheTimeline('max-age', 60, true).visits.map(visit => visit.outcome === 'hit' ? '-' : visit.status === 304 ? '304' : `200 ${visit.served}`))

    // The overview draws the 16 bits as 4 rows of 4 ("1 · i0 i2"): after eight writes they match the example.
    const bloom = SPECS['bloom-filters'].find(idea => idea.idea === 'overview')
    if (bloom?.kind !== 'grid') throw new Error('The Bloom filter should expose its bit positions')
    const cells = bloom.steps[2].cells ?? []
    expect(cells.flat().map(cell => Number(markText(cell).split(' ')[0]))).toEqual(bloomFixture(16, 3, 8).bits)

    const eviction = SPECS['eviction-policies'].find(idea => idea.idea === 'overview')
    if (eviction?.kind !== 'slots') throw new Error('Eviction should show the policies’ resident keys')
    const rows = slotsAt(eviction, 2).rows
    const examples = (['lru', 'lfu', 'noeviction'] as const).map(policy => evictionTrace(policy, 3, 8))
    const rendered = [rows.lru, rows.lfu, rows.noevict]
    rendered.forEach((row, index) => {
      expect(row.map(markText)).toEqual(examples[index].trace[13].resident.map(evictionKey))
    })
    expect(examples.map(trace => trace.hits)).toEqual([5, 7, 8])
  })

  it('projects a board around its centre and clips motion routes at both ends', () => {
    expect(boardPoint([450, 220], 24, 20)).toEqual([450, 200])
    expect(boardPoint([600, 220], 24)).not.toEqual(boardPoint([600, 220], 0))
    expect(connection([0, 0], [120, 0], 20, 30)).toBe('M 20 0 Q 60 0 90 0')
    expect(connection([0, 0], [0, 0], 20, 30)).toBe('')
  })
})
