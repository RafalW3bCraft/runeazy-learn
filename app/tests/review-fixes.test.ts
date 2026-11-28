import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loopPhase, measuredLine, nowAfter, resetIsTask } from '@runeazy/learn-engine/lib/loop'
import { getLesson } from '@runeazy/learn-content/lessons'
import { trafficPresets } from '../src/lib/controls'
import { listUnit } from '@runeazy/learn-engine/stage/PartList'
import { shownLines } from '../src/lib/runlog'
import { keyCompact } from '../src/ui/frame/KeyLine'
import { selectAsMenu } from '../src/lib/controls'

const css = (name: string) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8')
/** The engine's sheet of the same name (the stage's own marks moved there). */
const engineCss = (name: string) => readFileSync(new URL(`../../packages/learn-engine/src/styles/${name}`, import.meta.url), 'utf8')

describe('the phone part list gives each part one value (18 phone)', () => {
  it('keeps only the first clause of a unit, with a spaced slash', () => {
    expect(listUnit('/4 busy · 0 waiting')).toBe('/ 4 busy')
    expect(listUnit('/ 15')).toBe('/ 15')
    expect(listUnit('%')).toBe('%')
    expect(listUnit('')).toBeUndefined()
  })

  it('lays a row out as a grid, so the value never sits on the name', () => {
    const rule = /\.p-parts li \{[^}]*\}/.exec(engineCss('phone.css'))?.[0] ?? ''
    expect(rule).toContain('display: grid')
    expect(engineCss('phone.css')).not.toMatch(/\.p-parts b \{[^}]*margin-left: auto/)
  })
})

describe('Do is done by a move, not by the cold start', () => {
  const base = {
    guess: null,
    setup: [{ set: { cacheSize: 15 } }],
    params: { cacheSize: 15 },
    failed: [],
    held: 0,
    wait: 12,
  }

  it('stays at Do while the state is met but the learner has made no move', () => {
    expect(loopPhase({ ...base, moved: false })).toBe('do')
    expect(loopPhase({ ...base, moved: true })).toBe('watch')
    // A finished experiment is Why whatever the stage shows.
    expect(loopPhase({ ...base, moved: false, done: true })).toBe('why')
  })

  it('rings Reset when the task is to press it', () => {
    expect(resetIsTask(['Press **Reset**, then watch the cache fill from empty.'])).toBe(true)
    expect(resetIsTask(['Drag **Cache size** to 40 items.'])).toBe(false)
    expect(resetIsTask(undefined)).toBe(false)
  })
})

describe('the highlighter row is ink on paper on both sheets (01, 16 blueprint)', () => {
  it('draws the Practise door on the tile, with ink on it, and its sub-line in ink', () => {
    const c = css('catalogue.css')
    const door = /\.c-row\.is-here \.c-door \{[^}]*\}/.exec(c)?.[0] ?? ''
    expect(door).toContain('background: var(--tile)')
    expect(door).toContain('color: var(--on-signal)')
    expect(door).not.toContain('--paper-2')
    expect(c).toMatch(/\.c-row\.is-here small[^{]*\{[^}]*color: var\(--on-signal\)/)
  })
})

describe('Watch reads means, not single samples, and Why says what was measured', () => {
  const samples = [10, 12, 8, 30, 2, 1, 1.5, 0.5].map((v, i) => ({ t: 10 + i * 0.5, v }))

  it('takes "now" as the mean of the last 5 s after the move', () => {
    // Move at 11.2: the samples after it are 30, 2, 1, 1.5, 0.5 (all inside the last 5 s).
    expect(nowAfter(samples, 11.2, 13.5)).toBeCloseTo(7)
    // Nothing after the move yet: the last sample.
    expect(nowAfter(samples, 13.5, 13.5)).toBe(0.5)
  })

  it('writes the measured change in words', () => {
    expect(measuredLine('Database reads / s', 2.4, 0.9, '2.4', '0.9')).toBe('Database reads / s fell from 2.4 to 0.9 on average')
    expect(measuredLine('Cache hit rate', 38, 79, '38%', '79%')).toBe('Cache hit rate rose from 38% to 79% on average')
    expect(measuredLine('Cache hit rate', 80, 80.5, '80%', '81%')).toBe('Cache hit rate stayed about 81%')
    expect(measuredLine('x', undefined, 1, '', '1')).toBeUndefined()
  })
})

describe('a traffic preset is on from the first screen (03: Busy at 4 req/s)', () => {
  it('Busy is the value Caching starts at', () => {
    const p = trafficPresets(getLesson('caching')!.scene.sim)!
    expect(p.levels.find((l) => l.name === 'Busy')!.value).toBe(p.control.default)
  })
})

describe('the run log keeps what you did in view (12, 14)', () => {
  it('shows the learner\'s latest line even when the system\'s crossings are newer', () => {
    const lines = [
      { t: 17, text: 'Cache hit rate went above 60' },
      { t: 4, text: 'Database reads / s went above 1.7' },
      { t: 1, text: 'You moved Cache size 15 → 40', you: true },
    ]
    expect(shownLines(lines, 2).map((l) => l.t)).toEqual([17, 1])
    expect(shownLines(lines, 3)).toHaveLength(3)
    expect(shownLines(lines.slice(0, 2), 1).map((l) => l.t)).toEqual([17])
  })
})

describe('the strip and the key line never push things out', () => {
  it('folds the key when its names are wider than the room beside the view controls', () => {
    expect(keyCompact(620, 600)).toBe(true)
    expect(keyCompact(600, 600)).toBe(false)
  })
  it('draws a choice with long option names as a menu', () => {
    const c = (options: [string, string][]) => ({ key: 'k', label: 'K', type: 'select' as const, default: options[0][0], options })
    expect(selectAsMenu(c([['a', 'Round robin'], ['b', 'Least connections']]))).toBe(false)
    expect(selectAsMenu(c([['a', 'Off'], ['b', 'After the p95 wait'], ['c', 'Both copies at once']]))).toBe(true)
  })
})
