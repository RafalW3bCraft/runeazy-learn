import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { tryList } from '../src/lib/markdown'
import { formatRoute, homeFromQuery, parseRoute } from '../src/lib/route'

/** The address bar says where the learner is, so a place can be linked to and the Back button works. */
describe('addresses', () => {
  it('name a topic, a step of the path, an example and a step of it', () => {
    expect(parseRoute('')).toEqual({})
    expect(parseRoute('/learn')).toEqual({ home: { view: 'topics' } })
    expect(parseRoute('/learn/topic/dns')).toEqual({ lessonId: 'dns', path: 'learn', list: true })
    expect(parseRoute('/learn/topic/dns/try')).toEqual({ lessonId: 'dns', path: 'try' })
    expect(parseRoute('/learn/topic/dns/examples/nameserver-down')).toEqual({ lessonId: 'dns', path: 'watch', example: 'nameserver-down' })
    expect(parseRoute('/learn/topic/dns/examples/nameserver-down/4')).toEqual({ lessonId: 'dns', path: 'watch', example: 'nameserver-down', step: 4 })
    expect(parseRoute('/learn/topic/dns/real/3')).toEqual({ lessonId: 'dns', path: 'real', step: 3 })
    // Anything unknown falls back to something that exists.
    expect(parseRoute('/learn/topic/dns/nonsense')).toEqual({ lessonId: 'dns', path: 'watch' })
    expect(parseRoute('/learn/topic/dns/quiz/3')).toEqual({ lessonId: 'dns', path: 'quiz' })
  })

  it('old addresses still work: they are read, and written back as their clean path', () => {
    expect(formatRoute(parseRoute('#/caching/learn/overview'))).toBe('/learn/topic/caching/ideas/overview')
    expect(formatRoute(parseRoute('#/dns/watch/nameserver-down/4'))).toBe('/learn/topic/dns/examples/nameserver-down/4')
    expect(formatRoute(parseRoute('#/real'))).toBe('/real-systems')
    expect(formatRoute(parseRoute('#/canvas'))).toBe('/design-canvas')
    expect(formatRoute({ home: homeFromQuery('?view=tools&item=postgresql') })).toBe('/tools/postgresql')
    expect(formatRoute({ home: homeFromQuery('?view=open-source') })).toBe('/tools')
    expect(formatRoute({ home: homeFromQuery('?subject=linux') })).toBe('/tools/linux')
    expect(formatRoute({ home: homeFromQuery('?subject=system-design') })).toBe('/learn/system-design')
    expect(formatRoute({ home: homeFromQuery('?view=real-systems') })).toBe('/real-systems/cases')
    expect(formatRoute(parseRoute('#/caching'))).toBe('/learn/topic/caching/ideas/list')
    expect(formatRoute(parseRoute('/learn/topic/caching'))).toBe('/learn/topic/caching/ideas/list')
  })

  it('every page has one clean path: lower case, hyphens, no hash, no query', () => {
    for (const address of ['/learn', '/learn/system-design', '/tools', '/tools/postgresql', '/internals/kubernetes', '/build-a-cloud', '/build-a-cloud/postgresql', '/real-systems', '/real-systems/cases', '/explore', '/design-canvas']) {
      expect(address).toMatch(/^\/[a-z0-9/-]*$/)
      expect(formatRoute(parseRoute(address)), address).toBe(address)
    }
  })

  it('read back as they were written', () => {
    for (const address of ['/learn', '/learn/topic/dns/examples', '/learn/topic/dns/try', '/learn/topic/dns/examples/nameserver-down', '/learn/topic/dns/examples/nameserver-down/4', '/learn/topic/dns/real/3', '/learn/topic/caching/quiz']) {
      expect(formatRoute(parseRoute(address)), address).toBe(address)
    }
  })

  it('gives activity lists and selected practice items separate addresses', () => {
    const listPaths = ['ideas', 'examples', 'try', 'real', 'inside']
    for (const part of listPaths) {
      const address = `/learn/topic/caching/${part}/list`
      expect(parseRoute(address).list).toBe(true)
      expect(formatRoute(parseRoute(address))).toBe(address)
    }
    for (const [tail, practice] of [
      ['experiment/3', { kind: 'experiment', index: 2 }],
      ['challenge/traffic-spike', { kind: 'challenge', id: 'traffic-spike' }],
      ['sandbox', { kind: 'sandbox' }],
      ['lab', { kind: 'lab' }],
    ] as const) {
      const address = `/learn/topic/caching/try/${tail}`
      expect(parseRoute(address)).toEqual({ lessonId: 'caching', path: 'try', practice })
      expect(formatRoute(parseRoute(address))).toBe(address)
    }
  })

  it('exist for every example of every topic', () => {
    for (const lesson of lessons) {
      for (const w of lesson.walkthroughs) {
        const address = formatRoute({ lessonId: lesson.meta.id, path: 'watch', example: w.id, step: w.steps.length })
        expect(parseRoute(address)).toEqual({ lessonId: lesson.meta.id, path: 'watch', example: w.id, step: w.steps.length })
      }
    }
  })
})

/** "Set it up for me": each thing to try can set the live system up with one click. */
describe.each(lessons.filter((l) => l.missions.length === 0).map((l) => [l.meta.id, l] as const))('one-click setups: %s', (_id, lesson) => {
  const controls = new Map((lesson.scene.sim?.controls ?? []).map((c) => [c.key, c]))
  const failable = new Set(lesson.scene.nodes.filter((n) => n.failable).map((n) => n.id))

  it('has a setup for every thing to try', () => {
    expect(lesson.tries, 'tries.json').toBeDefined()
    expect(lesson.tries!.length, 'one entry per item under "## Try it"').toBe(tryList(lesson.content).length)
  })

  it('only moves controls that exist, to values they allow, and only breaks parts that can fail', () => {
    for (const [i, steps] of (lesson.tries ?? []).entries()) {
      for (const step of steps ?? []) {
        const at = `thing to try ${i + 1}`
        if ('set' in step) {
          for (const [key, value] of Object.entries(step.set)) {
            const control = controls.get(key)
            expect(control, `${at}: control "${key}"`).toBeDefined()
            if (control?.type === 'slider') {
              expect(typeof value, `${at}: ${key}`).toBe('number')
              expect((value as number) >= control.min && (value as number) <= control.max, `${at}: ${key} = ${value} is outside ${control.min}..${control.max}`).toBe(true)
            } else if (control?.type === 'toggle') {
              expect(typeof value, `${at}: ${key}`).toBe('boolean')
            } else if (control?.type === 'select') {
              expect(control.options.map((o) => (Array.isArray(o) ? o[0] : (o as { value: unknown }).value)), `${at}: ${key} = ${value}`).toContain(value)
            }
          }
        } else if ('fail' in step || 'recover' in step) {
          for (const id of 'fail' in step ? step.fail : step.recover) expect(failable.has(id), `${at}: "${id}" cannot fail`).toBe(true)
        } else {
          expect('spike' in step, `${at}: only set, fail, recover and spike are understood`).toBe(true)
        }
      }
    }
  })
})

/** Each level has its own complete roadmap; the home page draws it as a 3D road. */
it('every topic is on at least one road', async () => {
  const { levelRoad } = await import('@runeazy/learn-content/lessons/roadmaps')
  const onARoad = new Set((['beginner', 'associate', 'professional', 'expert'] as const).flatMap((level) => levelRoad(level).topics.map((t) => t.id)))
  for (const lesson of lessons) expect(onARoad.has(lesson.meta.id), `${lesson.meta.id} is on no road`).toBe(true)
})

describe.each(['beginner', 'associate', 'professional', 'expert'] as const)('the %s roadmap', (level) => {
  it('is complete: built topics have examples for the level, and each planned topic says what it will cover', async () => {
    const { levelRoad } = await import('@runeazy/learn-content/lessons/roadmaps')
    const road = levelRoad(level)
    expect(road.name.length).toBeGreaterThan(3)
    expect(road.goal.length).toBeGreaterThan(8)
    expect(road.about.length).toBeGreaterThan(40)
    expect(road.topics.length).toBeGreaterThanOrEqual(14)
    // Product and cloud lessons extend the roads; no road can contain more distinct topics than the catalogue.
    expect(road.topics.length, 'a road stays within the catalogue').toBeLessThanOrEqual(lessons.length)
    expect(new Set(road.topics.map((t) => t.id)).size, 'a topic appears twice').toBe(road.topics.length)
    expect(road.modules.flatMap((m) => m.ids)).toEqual(road.topics.map((t) => t.id))
    // A topic sits on the roads it has examples for: every topic is on one road at least.
    for (const topic of road.topics) {
      expect(topic.title.length, topic.id).toBeGreaterThan(2)
      expect(topic.title.length, `${topic.id}: title fits a label`).toBeLessThanOrEqual(44)
      expect(topic.short.length, `${topic.id}: short name`).toBeGreaterThan(2)
      expect(topic.short.length, `${topic.id}: short name fits a crowded road`).toBeLessThanOrEqual(18)
      expect(topic.about.length, `${topic.id}: about`).toBeGreaterThan(40)
      // A ready topic has something to open at this level; a planned one names the part that stands for it.
      if (topic.lesson) expect(topic.examples.length, `${topic.id}: examples for ${level}`).toBeGreaterThan(0)
      else expect(topic.model, `${topic.id}: model`).toBeTruthy()
    }
    // All four roads are fully built: every stop opens a topic.
    expect(road.topics.filter((t) => !t.lesson).map((t) => t.id), `the ${level} road is complete`).toEqual([])
  })

  it('is drawn as one unbroken road along the grid, with room for every label', async () => {
    const { roadmap } = await import('../src/lib/roadmap')
    const { levelRoad } = await import('@runeazy/learn-content/lessons/roadmaps')
    const { stops, road, modules } = roadmap(level)
    expect(stops.map((s) => s.item.id)).toEqual(levelRoad(level).topics.map((t) => t.id))
    for (const a of stops) {
      for (const b of stops) {
        if (a !== b) expect(Math.hypot(a.node.pos[0] - b.node.pos[0], a.node.pos[2] - b.node.pos[2]), `${a.item.id} and ${b.item.id}`).toBeGreaterThanOrEqual(3.5)
      }
    }
    expect(road[0].from).toEqual(stops[0].node.pos)
    expect(road[road.length - 1].to).toEqual(stops[stops.length - 1].node.pos)
    road.forEach((piece, i) => {
      if (i > 0) expect(piece.from, `piece ${i}`).toEqual(road[i - 1].to)
      expect(piece.from[0] === piece.to[0] || piece.from[2] === piece.to[2], `piece ${i} follows a grid line`).toBe(true)
    })
    expect(modules.flatMap((m) => m.ids)).toEqual(stops.map((s) => s.item.id))
  })
})
