import { describe, expect, it } from 'vitest'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { cardWeight, failActions, trafficPresets } from '../src/lib/controls'
import { clock, keptEvents, runLine, runLog, runLogText } from '../src/lib/runlog'
import type { RunEvent } from '../src/store/useAppStore'

const caching = getLesson('caching')!
const names = { controls: caching.scene.sim!.controls!, nodes: caching.scene.nodes }

describe('the run log, in words', () => {
  it('says each event as what you did or what the system did', () => {
    expect(runLine({ t: 41, kind: 'set', key: 'cacheSize', from: 15, to: 40, text: '' }, names)).toBe('You moved Cache size 15 → 40')
    expect(runLine({ t: 1, kind: 'set', key: 'cacheOn', from: true, to: false, text: '' }, names)).toBe('You turned Cache enabled off')
    expect(runLine({ t: 1, kind: 'preset', key: 'rps', from: 4, to: 10, text: 'Traffic: Rush hour' }, names)).toBe('You set Traffic to Rush hour: 4 → 10')
    expect(runLine({ t: 1, kind: 'fail', key: 'cache', text: '' }, names)).toBe('You failed Cache (Redis)')
    expect(runLine({ t: 1, kind: 'restore', key: 'db', text: '' }, names)).toBe('You brought back Database')
    expect(runLine({ t: 1, kind: 'restore', text: 'Put it all back' }, names)).toBe('You put it all back')
    expect(runLine({ t: 0, kind: 'reset', text: 'Reset' }, names)).toBe('You reset the system')
    expect(runLine({ t: 55, kind: 'cross', text: 'Cache hit rate went above 60' }, names)).toBe('Cache hit rate went above 60')
  })

  it('keeps one crossing per number between two moves, and lists the newest first', () => {
    const events: RunEvent[] = [
      { t: 10, kind: 'set', key: 'cacheSize', from: 15, to: 40, text: '' },
      { t: 20, kind: 'cross', text: 'Database reads / s went below 1.7' },
      { t: 21, kind: 'cross', text: 'Database reads / s went above 1.7' },
      { t: 22, kind: 'cross', text: 'Cache hit rate went above 60' },
      { t: 30, kind: 'preset', key: 'rps', from: 4, to: 10, text: 'Traffic: Rush hour' },
      { t: 31, kind: 'cross', text: 'Database reads / s went above 1.7' },
    ]
    expect(keptEvents(events).map((e) => e.t)).toEqual([10, 20, 22, 30, 31])
    const lines = runLog(events, names, [{ t: 8, text: 'Prediction kept: more cache hits' }])
    expect(lines.map((l) => l.t)).toEqual([31, 30, 22, 20, 10, 8])
    expect(runLogText(lines).split('\n')[0]).toBe('00:08  Prediction kept: more cache hits')
  })

  it('writes the clock as mm:ss', () => {
    expect(clock(0)).toBe('00:00')
    expect(clock(41.7)).toBe('00:41')
    expect(clock(136)).toBe('02:16')
  })
})

describe('Break it and the control cards', () => {
  it('has a Fail button per part that can fail, or per group of parts of a kind', () => {
    expect(failActions(caching.scene.nodes).map((a) => a.label)).toEqual(['Fail cache', 'Fail database'])
    const lb = getLesson('load-balancer')!
    expect(failActions(lb.scene.nodes)).toEqual([{ label: 'Fail a server', parts: ['server-a', 'server-b', 'server-c', 'server-d', 'server-e'] }])
  })

  it.each(lessons.map((l) => [l.meta.id, l] as const))('%s: every Fail button names parts of the live system that can fail', (_id, l) => {
    for (const a of failActions(l.scene.nodes)) {
      expect(a.label).toMatch(/^Fail (a )?[a-z0-9-]+$/)
      for (const id of a.parts) expect(l.scene.nodes.find((n) => n.id === id)?.failable).toBe(true)
    }
  })

  it('sizes the cards: a switch narrow, a slider one share, traffic with presets more', () => {
    const [toggle, size, rps] = caching.scene.sim!.controls!
    expect(cardWeight(toggle, false)).toBeLessThan(cardWeight(size, false))
    expect(cardWeight(rps, Boolean(trafficPresets(caching.scene.sim)))).toBeGreaterThan(cardWeight(size, false))
  })
})
