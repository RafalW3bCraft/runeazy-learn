import { describe, expect, it } from 'vitest'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { COURSE, courseTopic, PARTS } from '../src/lib/course'
import { coreCells, courseCounts, isOffRoad, nextOnRoad, offRoadLine, roadState, rowState } from '../src/lib/home'
import { emptyProgress, type Progress } from '../src/lib/progress'

const done = { ...emptyProgress(), earlier: { complete: true as const } }
const lesson = (id: string) => courseTopic(id)!.lesson

/** The returning visitor of screen 01: five topics done, two started. */
const seeded: Progress = {
  'client-server': done,
  'http-https': done,
  'apis-rest': done,
  dns: done,
  'scaling-up-out': done,
  'load-balancer': { ...emptyProgress(), ideas: ['overview'] },
  caching: { ...emptyProgress(), experiments: [0], earlier: { learn: true } },
}

describe('home: the contents', () => {
  it('lists all 366 topics in place order under the ten parts, Whole systems last', () => {
    expect(PARTS.map((p) => p.name)).toEqual(['The web', 'Names and the edge', 'The front door', 'Servers', 'Cache', 'Databases', 'Queues and streams', 'Many machines, one truth', 'Running it', 'Whole systems'])
    const order = PARTS.flatMap((p) => p.items.map((t) => t.number))
    expect(order).toEqual(COURSE.map((_, i) => i + 1))
    expect(order.length).toBe(366)
  })

  it('draws a row as done, started or new, and a started core as three cells', () => {
    expect(rowState(lesson('dns'), seeded.dns)).toBe('done')
    expect(rowState(lesson('caching'), seeded.caching)).toBe('started')
    expect(rowState(lesson('cdn'), undefined)).toBe('new')
    expect(coreCells(lesson('caching'), seeded.caching)).toEqual(['f', 'h', ''])
    expect(coreCells(lesson('load-balancer'), seeded['load-balancer'])).toEqual(['h', '', ''])
    expect(courseCounts(seeded)).toEqual({ done: 5, started: 2 })
    expect(courseCounts({})).toEqual({ done: 0, started: 0 })
  })
})

describe('home: the road', () => {
  it('counts the Beginner road: 5 of 22 done, 2 started, in module 1 of 6', () => {
    const road = roadState('beginner', seeded)
    expect(road.total).toBe(levelRoad('beginner').topics.filter((t) => t.lesson).length)
    expect(road.total).toBe(65)
    expect(road.done).toBe(5)
    expect(road.started).toBe(2)
    expect(road.cells.filter((c) => c === 'f').length).toBe(5)
    expect(road.cells.filter((c) => c === 'h').length).toBe(2)
    expect(road.module).toEqual({ at: 1, of: 9, name: 'How the web works' })
  })

  it('starts a first visit at 0, in module 1, on its first topic', () => {
    const road = roadState('beginner', {})
    expect(road.done).toBe(0)
    expect(road.module.at).toBe(1)
    expect(nextOnRoad(road)).toBe('networking-basics')
  })

  it('names the road\'s next topic: the first not started, leaving out what Continue resumes', () => {
    const road = roadState('beginner', seeded)
    expect(nextOnRoad(road, 'caching')).toBe('networking-basics')
    // With every topic started or done, the first not done that Continue does not already resume.
    const all: Progress = Object.fromEntries(road.ids.map((id) => [id, { ...emptyProgress(), ideas: ['overview'] }]))
    expect(nextOnRoad(roadState('beginner', all), 'client-server')).toBe('networking-basics')
    const finished: Progress = Object.fromEntries(road.ids.map((id) => [id, done]))
    expect(nextOnRoad(roadState('beginner', finished))).toBeUndefined()
  })

  it('follows the level: every road holds only built topics', () => {
    for (const level of ['beginner', 'associate', 'professional', 'expert'] as const) {
      const road = roadState(level, {})
      expect(road.ids.length).toBeGreaterThan(0)
      for (const id of road.ids) expect(courseTopic(id), `${level} ${id}`).toBeDefined()
    }
  })
})

describe('home: off the road', () => {
  it('is off the road when Continue resumes a topic the road does not hold', () => {
    const road = roadState('beginner', seeded)
    expect(isOffRoad('caching', road)).toBe(false)
    expect(isOffRoad('tail-latency', road)).toBe(true)
  })

  it('says so in one line, and where the road goes on', () => {
    const line = offRoadLine('Tail latency', courseTopic('cdn'))
    expect(line.lead).toBe('You opened Tail latency yourself; it is not on your road yet.')
    expect(line.bold).toBe('Your road continues at 17, Content Delivery Network.')
    expect(offRoadLine('Tail latency', courseTopic('cdn'), true).lead).toBe('Not on your road.')
    expect(offRoadLine('Tail latency', undefined).bold).toBe('Every topic on your road is done.')
  })
})
