import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MEASURE, SCREENS, judge, type Box, type Measured } from './support/screenCheck'

/**
 * DESIGN.md 12.6 step 3: check.py's drawing rules over the 18 screens of the design (tests/support/screenCheck.ts).
 * The rules themselves are proved here on made-up pages. The screens are measured in a real browser when a built
 * development app and the shot tool are given:
 *
 *   SCREEN_CHECK_BASE=http://localhost:5196/ui-integrated SHOT_TOOL=/path/to/tools/shot.mjs pnpm exec vitest run tests/screen-check.test.ts
 */
const page = (over: Partial<Measured> = {}): Measured => ({
  phone: false,
  cam: { x: 0, y: 100, w: 900, h: 600 },
  parts: [{ id: 'cache', x: 100, y: 300, w: 80, h: 60 }],
  labels: [{ id: 'cache', x: 100, y: 250, w: 120, h: 40 }],
  notes: [],
  cards: [],
  tokens: [],
  panels: [{ id: 'margin', x: 960, y: 0, w: 480, h: 900 }],
  simulationButtons: [],
  leaders: [],
  targets: [],
  small: [],
  cut: [],
  ...over,
})
const count = (r: ReturnType<typeof judge>) => Object.values(r).reduce((n, v) => n + v.length, 0)

describe('the drawing rules of check.py', () => {
  it('a clean page is clear', () => {
    expect(count(judge(page()))).toBe(0)
  })

  it('keeps simulation controls by the simulator and reclaims the old playback row', () => {
    const controls = { id: 'ph-ctl', x: 0, y: 650, w: 390, h: 88 }
    const run = { x: 8, y: 658, w: 68, h: 44 }
    const regions = (simulationButtons: Box[]) => judge(page({ panels: [controls], simulationButtons })).regions
    expect(regions([run])).toEqual([])
    expect(regions([{ ...run, y: 96 }])).toHaveLength(1)
    expect(regions([run, run])).toHaveLength(1)
    expect(judge(page({ panels: [{ ...controls, id: 'lesson-playback' }] })).regions).toHaveLength(1)
  })

  it('1 regions: a panel over a label, and a label outside the stage', () => {
    const r = judge(page({ panels: [{ id: 'strip', x: 0, y: 240, w: 900, h: 30 }], labels: [{ id: 'db', x: 880, y: 250, w: 60, h: 30 }] }))
    expect(r.regions).toContain('strip over the label db')
    expect(r.regions).toContain('the label db is outside the stage')
  })

  it('2 labels: a label over a part, two labels over each other, a message under a label', () => {
    const r = judge(
      page({
        labels: [
          { id: 'cache', x: 100, y: 290, w: 120, h: 40 },
          { id: 'db', x: 150, y: 300, w: 120, h: 40 },
        ],
        tokens: [{ id: 'message', x: 160, y: 310, w: 10, h: 10 }],
      }),
    )
    expect(r.labels).toContain('the label cache is over the part cache')
    expect(r.labels).toContain('the label cache and the label db overlap')
    expect(r.labels).toContain('a message under the label cache')
  })

  it('3 card: within 48 px of its message, unless it stands on the free floor', () => {
    const card = { id: 'card', x: 400, y: 400, w: 200, h: 80, side: 'right' }
    const tokens = [{ id: 'message', x: 300, y: 420, w: 10, h: 10 }]
    expect(judge(page({ cards: [card], tokens })).card).toEqual(['the card is 90 px from its message'])
    expect(judge(page({ cards: [{ ...card, side: 'floor' }], tokens })).card).toEqual([])
    expect(judge(page({ cards: [{ ...card, x: 340 }], tokens })).card).toEqual([])
  })

  it('4 leaders: 96 px or shorter', () => {
    expect(judge(page({ leaders: [{ x1: 0, y1: 0, x2: 60, y2: 80 }] })).leaders).toEqual(['a leader 100 px long'])
    expect(judge(page({ leaders: [{ x1: 0, y1: 0, x2: 60, y2: 70 }] })).leaders).toEqual([])
  })

  it('5 targets: 32 x 32 on a desktop, 44 x 44 on a phone', () => {
    const targets = [{ id: 'button "Next"', x: 0, y: 0, w: 40, h: 40 }]
    expect(judge(page({ targets })).targets).toEqual([])
    expect(judge(page({ targets, phone: true })).targets).toEqual(['button "Next" is 40 x 40'])
  })

  it('6 text: small text and cut text', () => {
    const r = judge(page({ small: [{ px: 11, text: 'hits' }], cut: ['Cache (Redis)'] }))
    expect(r.text).toEqual(['11 px: "hits"', 'cut: "Cache (Redis)"'])
  })

  it('covers the 18 screens of the design at their sizes', () => {
    expect(new Set(SCREENS.map((s) => s.mock.replace(/^(\d+)-.*$/, '$1'))).size).toBe(17)
    expect(SCREENS.flatMap((s) => s.sizes).length).toBeGreaterThanOrEqual(30)
  })
})

const BASE = process.env.SCREEN_CHECK_BASE
const SHOT = process.env.SHOT_TOOL
describe.skipIf(!BASE || !SHOT)('the 18 screens, measured in the browser', () => {
  it('break none of the rules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'screen-check-'))
    const shots = SCREENS.flatMap((s) =>
      s.sizes.map(([w, h]) => ({ name: `${s.mock} ${w}x${h}`, route: s.route, w, h, storage: s.storage, fresh: s.fresh, theme: s.theme ?? 'light', js: `${s.js ?? ''}\n${MEASURE}`, out: join(dir, `${s.mock}-${w}.png`) })),
    )
    const plan = join(dir, 'plan.json')
    writeFileSync(plan, JSON.stringify(shots))
    const out = execFileSync('node', [SHOT!, '--base', BASE!, '--plan', plan], { encoding: 'utf8', timeout: (shots.length * 60 + 120) * 1000 })
    const lines = out.split('\n').filter((l) => l.startsWith('SHOT '))
    expect(lines.length).toBe(shots.length)
    const report: Record<string, string[]> = {}
    lines.forEach((line, i) => {
      let m: unknown = JSON.parse(line.slice(line.indexOf(' ', 5) + 1))
      if (typeof m === 'string') m = JSON.parse(m)
      const r = judge(m as Measured)
      const all = Object.entries(r).flatMap(([k, v]) => v.map((x) => `${k}: ${x}`))
      if (all.length) report[shots[i].name] = all
    })
    expect(report).toEqual({})
  }, 3_600_000)
})
