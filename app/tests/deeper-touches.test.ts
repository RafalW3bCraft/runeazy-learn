import { describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { boardLayout, boardSub, boardTitle, COLUMN_BELOW, gutter, labelLines, labelWidth, lookedFor, slotsOf, stepLines, wrapText } from '../src/lib/inside'
import { BUDGET, isNil, linesName, sourceLine, sourceName, touchesOf, touchesSentence } from '../src/lib/touches'
import { factsYears } from '../src/ui/deeper/realText'

const caching = lessons.find((l) => l.meta.id === 'caching')!
const view = (id: string) => caching.inside!.find((v) => v.id === id)!
const allViews = lessons.flatMap((l) => (l.inside ?? []).map((v) => ({ lesson: l, view: v })))

describe('deeper: what a line touches (04, the strip)', () => {
  it('says step 3 of the app server as the design does', () => {
    const t = touchesOf(view('cache-aside'), 2)
    expect(touchesSentence(t)).toBe('Line 3 touches: reads key = product:42, asks Redis GET product:42, writes hit = nil, a miss')
  })
  it('draws nil as the slow path, never as an answer', () => {
    const hit = touchesOf(view('cache-aside'), 2).touches.find((x) => x.name === 'hit')!
    expect(hit.slow).toBe(true)
    expect(isNil('nil')).toBe(true)
    expect(isNil('(nil)')).toBe(true)
    expect(isNil('Desk lamp, $25')).toBe(false)
    // The hit at step 7 is a value: not slow.
    const later = touchesOf(view('cache-aside'), 6).touches.find((x) => x.name === 'hit')!
    expect(later.slow).toBe(false)
  })
  it('names the lines: one, two, or a range', () => {
    expect(linesName({ title: '', text: '', line: 3 })).toBe('Line 3')
    expect(linesName({ title: '', text: '', line: [6, 7] })).toBe('Lines 6 and 7')
    expect(linesName({ title: '', text: '', line: [4, 6] })).toBe('Lines 4 to 6')
    expect(linesName({ title: '', text: '' })).toBeUndefined()
    expect(touchesOf(view('cache-aside'), 3).head).toBe('Lines 6 and 7 touch')
  })
  it('the first step reads what the stores already held, it does not add it', () => {
    const t = touchesOf(view('cache-aside'), 0)
    expect(t.touches.filter((x) => x.verb === 'adds')).toEqual([])
  })
  it('keeps to one line of the strip on every step of every view', () => {
    for (const { lesson, view: v } of allViews)
      v.steps.forEach((_, at) => {
        const t = touchesOf(v, at)
        if (t.touches.length > 1) expect(touchesSentence(t).length, `${lesson.meta.id} ${v.id} ${at + 1}`).toBeLessThanOrEqual(BUDGET)
      })
  })
})

describe('deeper: the source link names the line it documents', () => {
  it('"Line 8 uses SET: Redis docs" on the app server', () => {
    const s = sourceLine(view('cache-aside'))!
    expect(s.text).toBe('Line 8 uses SET: Redis docs')
    expect(s.line).toBe(8)
  })
  it('says "is" for the line that defines the function the source is about', () => {
    const s = sourceLine(view('redis-expire'))!
    expect(s.what).toBe('activeExpireCycle()')
    expect(s.text).toBe(`Line ${s.line} is activeExpireCycle(): expire.c`)
    expect(view('redis-expire').code!.text.split('\n')[s.line! - 1]).toMatch(/function activeExpireCycle\(/)
  })
  it('falls back to the source itself when no line of the code is what it documents', () => {
    const s = sourceLine(view('redis-eviction'))!
    expect(s.line).toBeUndefined()
    expect(s.text).toBe('redis/src/evict.c')
  })
  it('the short name of a source: before a colon, or a file name', () => {
    expect(sourceName('Redis docs: the SET command')).toBe('Redis docs')
    expect(sourceName('redis/src/expire.c')).toBe('expire.c')
  })
  it('every line it names, in every topic, really is that line', () => {
    let named = 0
    for (const { lesson, view: v } of allViews) {
      const s = sourceLine(v)
      if (!v.real) expect(s).toBeUndefined()
      if (!s || s.line === undefined) continue
      named++
      const line = v.code!.text.split('\n')[s.line - 1]
      expect(line.toLowerCase(), `${lesson.meta.id} ${v.id}`).toContain(s.what!.replace('()', '').toLowerCase())
    }
    expect(named).toBeGreaterThan(10)
  })
})

describe('deeper: the boards (04)', () => {
  it('looked for and not there: the key of an ask answered with nil', () => {
    expect(lookedFor(view('cache-aside'), 2)).toEqual([{ box: 'redis', key: 'product:42' }])
    expect(lookedFor(view('cache-aside'), 6)).toEqual([])
  })
  it('titles and second lines', () => {
    const v = view('cache-aside')
    expect(boardTitle(v.boxes[0], 'App Server')).toBe('App Server: variables in getProduct')
    expect(boardTitle(v.boxes[1], 'App Server')).toBe('Redis: what the cache holds')
    expect(boardSub(v.boxes[0])).toBe('Name and value')
    expect(boardSub(v.boxes[2])).toBe('Id and row')
  })
  it('wraps long values at spaces and commas, and keeps short ones whole', () => {
    expect(wrapText('Desk lamp, $25', 20)).toEqual(['Desk lamp, $25'])
    expect(wrapText('{"name":"Desk lamp"} ttl 300', 12).every((l) => l.length <= 12)).toBe(true)
    expect(wrapText('{"name":"Desk lamp"} ttl 300', 12).join('').replace(/\s/g, '')).toBe('{"name":"Desk lamp"} ttl 300'.replace(/\s/g, ''))
  })
  it('puts the three boards of the app server side by side on a 1440 stage, one height, a wire gutter between', () => {
    // The 1440 stage leaves 904 px; InsideBoards lays out at that width over its smallest scale (13/15), as drawn.
    const width = 904 / (13 / 15)
    const l = boardLayout(view('cache-aside'), width, 'App Server')
    expect(new Set(l.boards.map((b) => b.y)).size).toBe(1)
    expect(new Set(l.boards.map((b) => b.h)).size).toBe(1)
    expect(l.width).toBeLessThanOrEqual(width)
    const [a, b] = [...l.boards].sort((x, y) => x.x - y.x)
    expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(76)
  })
  it('breaks a wire label at spaces and colons, never over its width', () => {
    expect(labelLines('GET product:42', 22)).toEqual(['GET product:42'])
    expect(labelLines('GET product:42', 10)).toEqual(['GET', 'product:42'])
    expect(labelLines('{"name":"Desk lamp"}', 10).every((l) => l.length <= 10)).toBe(true)
    expect(labelLines('{"name":"Desk lamp"}', 10).join('').replace(/\s/g, '')).toBe('{"name":"Desklamp"}')
  })
  it('keeps a gutter wide enough for the labels of the wires that cross it (04)', () => {
    const v = view('cache-aside')
    const [app, redis] = v.boxes
    for (const chars of [22, 14, 10]) expect(gutter(v, app, redis, chars)).toBeGreaterThan(labelWidth('GET product:42', chars))
    const l = boardLayout(v, 904 / (13 / 15), 'App Server')
    const [a, b] = [...l.boards].sort((x, y) => x.x - y.x)
    expect(b.x - (a.x + a.w)).toBeGreaterThan(labelWidth('GET product:42', l.labelChars))
  })
  it('never wraps a short value inside its plate at the laptop width ("product:42", the Mug row)', () => {
    const v = view('cache-aside')
    for (const width of [700, 860, 904]) {
      const l = boardLayout(v, width, 'App Server')
      for (const b of l.boards) {
        if (b.box.kind !== 'table' && b.box.kind !== 'vars') continue
        for (const s of slotsOf(b, [{ id: 'k', text: 'key', sub: 'product:42', state: 'same', hi: false, bad: false }])) expect(s.valLines).toEqual(['product:42'])
      }
    }
  })
  it('stands every board in one column on the phone', () => {
    const l = boardLayout(view('cache-aside'), COLUMN_BELOW - 200, 'App Server')
    expect(l.column).toBe(true)
    expect(new Set(l.boards.map((b) => b.x)).size).toBe(1)
    expect(l.boards.length).toBe(3)
  })
  it('no two boards, titles included, overlap, in any view at either stage width', () => {
    for (const { lesson, view: v } of allViews)
      for (const width of [904, 927, 1043]) {
        const part = lesson.scene.nodes.find((n) => n.id === v.part)?.label ?? v.part
        const { boards } = boardLayout(v, width, part)
        expect(boards.length, `${lesson.meta.id} ${v.id}`).toBe(v.boxes.length)
        for (const a of boards)
          for (const b of boards) {
            if (a === b) continue
            const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y - b.titleH || b.y + b.h <= a.y - a.titleH
            expect(apart, `${lesson.meta.id} ${v.id} at ${width}: ${a.box.id} and ${b.box.id}`).toBe(true)
          }
      }
  })
  it('every arrow of every step goes between two boards of its view, and asks name what they ask', () => {
    for (const { lesson, view: v } of allViews)
      for (const s of v.steps)
        for (const f of s.flow ?? []) {
          const ids = v.boxes.map((b) => b.id)
          expect(ids, `${lesson.meta.id} ${v.id}`).toContain(f.from)
          expect(ids, `${lesson.meta.id} ${v.id}`).toContain(f.to)
          expect(f.label.trim().length).toBeGreaterThan(0)
        }
  })
  it('the arrows of Caching light only lines the code has', () => {
    const v = view('cache-aside')
    const lines = v.code!.text.split('\n').length
    for (const s of v.steps) for (const n of stepLines(s)) expect(n).toBeLessThanOrEqual(lines)
  })
})

describe('deeper: the real system', () => {
  it('the years of the facts: the case, and a peak another year', () => {
    expect(factsYears(caching.real!)).toBe('2013, and the 2014 peak')
    expect(factsYears({ asOf: '2016', facts: [['Requests', 'many']] })).toBe('2016')
    expect(factsYears({ asOf: '2016', facts: [['Users (2018)', 'x'], ['At peak (2020)', 'y']] })).toBe('2016, 2018 and the 2020 peak')
  })
})
