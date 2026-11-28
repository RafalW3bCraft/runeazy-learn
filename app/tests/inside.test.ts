import { describe, expect, it } from 'vitest'
import { LEVELS, type InsideView, type Lesson } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { insideStates, shownItems } from '../src/lib/inside'

/**
 * Every look inside a part must play: the part is on the topic's stage, every box it fills exists, every item
 * a step points at is on the board at that step, and every code line it lights is in the code. The words follow
 * the house rules: short, plain, no em dashes, no emoji.
 */
const KINDS = ['table', 'list', 'tree', 'ring', 'meter', 'vars']
const EMOJI = /\p{Extended_Pictographic}/u
const words = (view: InsideView) => [view.title, view.summary, ...view.steps.flatMap((s) => [s.title, s.text]), ...view.boxes.map((b) => b.label), view.real?.text ?? '']

const withInside = lessons.filter((l) => (l.inside?.length ?? 0) > 0)

describe('inside: every topic', () => {
  it('has an Inside step', () => {
    expect(lessons.filter((l) => !l.inside?.length).map((l) => l.meta.id)).toEqual([])
  })
})

describe('inside: shownItems', () => {
  const view = withInside[0]?.inside?.[0]
  it('marks new items, and shows a gone item once more in its old place', () => {
    const lru = lessons.find((l) => l.meta.id === 'caching')?.inside?.find((v) => v.id === 'build-lru')
    expect(lru).toBeDefined()
    const drop = lru!.steps.findIndex((s) => s.title.startsWith('Drop b'))
    const list = shownItems(lru!, drop, 'list')
    expect(list.map((i) => `${i.id}:${i.state}`)).toEqual(['a:same', 'c:same', 'b:gone'])
    const add = shownItems(lru!, drop + 1, 'list')
    expect(add.map((i) => `${i.id}:${i.state}`)).toEqual(['d:new', 'a:same', 'c:same'])
  })
  it('keeps what a box holds until a step changes it', () => {
    if (!view) return
    const states = insideStates(view)
    expect(states.length).toBe(view.steps.length)
  })
})

describe.each(withInside.map((l) => [l.meta.id, l] as const))('inside: %s', (_id, lesson: Lesson) => {
  const views = lesson.inside!
  const parts = new Set(lesson.scene.nodes.map((n) => n.id))

  it('has two to six views, easiest first, each inside a part on the stage', () => {
    expect(views.length).toBeGreaterThanOrEqual(2)
    expect(views.length).toBeLessThanOrEqual(6)
    expect(new Set(views.map((v) => v.title)).size, 'two views share a title').toBe(views.length)
    expect(new Set(views.map((v) => v.id)).size, 'duplicate view ids').toBe(views.length)
    const levels = views.map((v) => LEVELS.indexOf(v.level))
    expect(levels.every((l) => l >= 0), 'level').toBe(true)
    expect([...levels].sort((a, b) => a - b), 'views go from the easiest level up').toEqual(levels)
    for (const v of views) {
      expect(parts.has(v.part), `${v.id}: part "${v.part}" is not on the topic's stage`).toBe(true)
      expect(v.id, `${v.id}: id is kebab-case`).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    }
  })

  for (const view of views) {
    describe(view.id, () => {
      const boxes = new Map(view.boxes.map((b) => [b.id, b]))
      const code = view.code?.text.split('\n') ?? []

      it('reads well: short, plain words', () => {
        expect(view.title.length, 'title').toBeGreaterThan(8)
        expect(view.title.length, 'title fits the board heading').toBeLessThanOrEqual(56)
        expect(view.summary.length, 'summary').toBeGreaterThan(30)
        expect(view.summary.length, 'summary is one sentence').toBeLessThanOrEqual(180)
        for (const s of view.steps) {
          expect(s.title.length, `step "${s.title}": title`).toBeGreaterThan(3)
          expect(s.title.length, `step "${s.title}": title fits the button`).toBeLessThanOrEqual(44)
          expect(s.text.length, `step "${s.title}": text`).toBeGreaterThan(40)
          expect(s.text.length, `step "${s.title}": text is two or three sentences`).toBeLessThanOrEqual(330)
        }
        for (const w of words(view)) {
          expect(w.includes('—'), `no em dashes: "${w}"`).toBe(false)
          expect(EMOJI.test(w), `no emoji: "${w}"`).toBe(false)
        }
      })

      it('has a few boxes of known kinds', () => {
        expect(view.boxes.length).toBeGreaterThanOrEqual(1)
        expect(view.boxes.length).toBeLessThanOrEqual(5)
        expect(boxes.size, 'duplicate box ids').toBe(view.boxes.length)
        for (const b of view.boxes) {
          expect(KINDS, `${b.id}: kind`).toContain(b.kind)
          expect(b.label.length, `${b.id}: label`).toBeGreaterThan(3)
          expect(b.label.length, `${b.id}: label`).toBeLessThanOrEqual(60)
          if (b.kind === 'meter') expect(b.max, `${b.id}: a meter needs max`).toBeGreaterThan(0)
        }
      })

      it('plays: five to ten steps, each filling real boxes with well-formed items', () => {
        expect(view.steps.length).toBeGreaterThanOrEqual(5)
        expect(view.steps.length).toBeLessThanOrEqual(10)
        for (const s of view.steps) {
          for (const [id, value] of Object.entries(s.set ?? {})) {
            const box = boxes.get(id)
            expect(box, `step "${s.title}" fills box "${id}" that does not exist`).toBeDefined()
            if (box!.kind === 'meter') {
              expect(typeof value, `step "${s.title}": meter "${id}" takes a number`).toBe('number')
              expect(value as number).toBeGreaterThanOrEqual(0)
              continue
            }
            expect(Array.isArray(value), `step "${s.title}": box "${id}" takes a list of items`).toBe(true)
            const items = value as { id: string; text: string; parent?: string; at?: number }[]
            expect(new Set(items.map((i) => i.id)).size, `step "${s.title}": duplicate item ids in "${id}"`).toBe(items.length)
            for (const i of items) {
              expect(typeof i.id === 'string' && i.id.length > 0, `step "${s.title}": item id`).toBe(true)
              expect(typeof i.text === 'string' && i.text.length > 0, `step "${s.title}": item text`).toBe(true)
              expect(i.text.length, `step "${s.title}": item "${i.text}" is too long for a cell`).toBeLessThanOrEqual(28)
              if (box!.kind === 'tree' && i.parent) expect(items.some((p) => p.id === i.parent), `step "${s.title}": tree parent "${i.parent}"`).toBe(true)
              if (box!.kind === 'ring') expect(i.at, `step "${s.title}": ring item "${i.id}" needs at (0-359)`).toBeGreaterThanOrEqual(0)
            }
          }
        }
        // Something happens on the board: at least half the steps change a box or point at something.
        const busy = view.steps.filter((s) => s.set || s.hi?.length || s.bad?.length).length
        expect(busy, 'most steps change or point at something on the board').toBeGreaterThanOrEqual(Math.ceil(view.steps.length / 2))
      })

      it('points only at things on the board', () => {
        const states = insideStates(view)
        view.steps.forEach((s, at) => {
          const here = new Set<string>(view.boxes.map((b) => b.id))
          for (const state of [states[at], at > 0 ? states[at - 1] : {}]) {
            for (const v of Object.values(state)) if (Array.isArray(v)) v.forEach((i) => here.add(i.id))
          }
          for (const id of [...(s.hi ?? []), ...(s.bad ?? [])]) expect(here.has(id), `step "${s.title}" points at "${id}", not on the board`).toBe(true)
        })
      })

      it('has short code, and every lit line is in it', () => {
        if (!view.code) return
        expect(code.length, 'code is short enough to read in one go').toBeLessThanOrEqual(36)
        for (const line of code) expect(line.length, `code line is too wide: "${line}"`).toBeLessThanOrEqual(64)
        expect(view.code.title.length).toBeGreaterThan(2)
        let lit = 0
        for (const s of view.steps) {
          if (s.line === undefined) continue
          lit++
          const [a, b] = typeof s.line === 'number' ? [s.line, s.line] : s.line
          expect(a, `step "${s.title}": line`).toBeGreaterThanOrEqual(1)
          expect(b, `step "${s.title}": line`).toBeGreaterThanOrEqual(a)
          expect(b, `step "${s.title}": line ${b} is past the end of the code`).toBeLessThanOrEqual(code.length)
          for (let n = a; n <= b; n++) expect(code[n - 1].trim().length, `step "${s.title}": line ${n} is blank`).toBeGreaterThan(0)
        }
        expect(lit, 'most steps light the code they are about').toBeGreaterThanOrEqual(Math.ceil(view.steps.length / 2))
      })

      it('links to the real source, if it names one', () => {
        if (!view.real) return
        expect(view.real.url).toMatch(/^https:\/\//)
        expect(view.real.label.length).toBeGreaterThan(3)
        expect(view.real.text.length).toBeGreaterThan(20)
        expect(view.real.text.length).toBeLessThanOrEqual(260)
      })
    })
  }
})
