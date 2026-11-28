import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { dimsSentence, scaleDims, timesIn } from '../src/lib/scale'

/** "This scene, to scale" (02): dimension lines from the times in a scene's message labels. */
describe('timesIn', () => {
  it('reads times with their units, as written', () => {
    expect(timesIn('200 OK, 52 ms')).toEqual([{ text: '52 ms', ms: 52 }])
    expect(timesIn('1 row, 47 ms')).toEqual([{ text: '47 ms', ms: 47 }])
    expect(timesIn('hit, 1 ms')).toEqual([{ text: '1 ms', ms: 1 }])
    expect(timesIn('took 1.5 s')).toEqual([{ text: '1.5 s', ms: 1500 }])
    expect(timesIn('300 µs')).toEqual([{ text: '300 µs', ms: 0.3 }])
  })

  it('does not read a clock, a count or a word as a time', () => {
    expect(timesIn('12:00:00 the key expires')).toEqual([])
    expect(timesIn('3 servers, 200 OK')).toEqual([])
    expect(timesIn('GET /products/42')).toEqual([])
  })
})

describe('scaleDims', () => {
  const caching = lessons.find((l) => l.meta.id === 'caching')!
  const name = (id: string) => ({ app: 'App Server', db: 'Database', cache: 'Cache (Redis)', client: 'Users' })[id] ?? id

  it('draws Caching idea 1, scene 1 as on mock-up 02: the whole request, and the database inside it', () => {
    const scene = learnWalks(caching)[0].steps[0]
    const dims = scaleDims(scene.packets ?? [], name)
    expect(dims.map((d) => [d.text, d.what])).toEqual([
      ['52 ms', 'the whole request'],
      ['47 ms', 'at the Database'],
    ])
    expect(dims[0]).toMatchObject({ from: 0, to: 100 })
    // 47 of 52, centred.
    expect(dims[1].to - dims[1].from).toBeCloseTo((47 / 52) * 100, 0)
    expect(dims[1].from).toBeCloseTo(100 - dims[1].to, 0)
    expect(dimsSentence(dims)).toBe('52 ms the whole request. 47 ms at the Database.')
  })

  it('draws nothing from fewer than two times, and at most three lines, longest first', () => {
    expect(scaleDims([{ label: 'GET /', path: ['a', 'b'] }], name)).toEqual([])
    expect(scaleDims([{ label: '5 ms', path: ['a', 'b'] }, { label: 'again 5 ms', path: ['b', 'a'] }], name)).toEqual([])
    const many = ['1 ms', '9 ms', '3 ms', '20 ms', '7 ms'].map((label) => ({ label, path: ['x', 'y'] }))
    const dims = scaleDims(many, name)
    expect(dims.map((d) => d.ms)).toEqual([20, 9, 7])
  })

  it('every scene of every topic gives lines that lie within the whole', () => {
    for (const lesson of lessons)
      for (const walk of learnWalks(lesson))
        for (const step of walk.steps)
          for (const d of scaleDims(step.packets ?? [], (id) => id)) {
            expect(d.from).toBeGreaterThanOrEqual(0)
            expect(d.to).toBeLessThanOrEqual(100)
            expect(d.to).toBeGreaterThanOrEqual(d.from)
          }
  })
})
