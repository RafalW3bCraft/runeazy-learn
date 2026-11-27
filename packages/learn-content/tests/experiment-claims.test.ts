import { describe, expect, it } from 'vitest'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { SimEngine } from '@runeazy/learn-engine/sim/engine'
import type { Expectation, Lesson, Params, SolveStep } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { statNumber } from '@runeazy/learn-engine/lib/metrics'

/*
 * Every experiment says what its watched numbers do (`expect` in experiments.json), and this file runs each
 * experiment in the real simulation to check it. The rules below are the same for every topic. If a rule is
 * wrong for a case, report it; do not change it here.
 *
 * HOW A TOPIC IS RUN
 * - The SimEngine is stepped in frames of 1/60 s, as the app does at 60 frames a second. Every live number is
 *   read every 0.25 s (4 readings a second). How often the numbers are read changes nothing in any topic.
 * - Seeds 1, 2 and 3, each in two orders (only the one-click set-ups of tries.json are applied, never the
 *   words of `do` or `then`):
 *     list order   one run per seed. Set-up 1 is applied at time 0, as the learner presses play. Each
 *                  experiment then runs for its `wait` (10 s when it has none), and the next set-up is applied.
 *     fresh start  one run per experiment and seed: 12 s at the defaults, then that experiment's set-up, then
 *                  its wait.
 *
 * BEFORE AND AFTER
 * - A reading is the number statNumber() gives (src/lib/metrics.ts: the stat's `num`, or else the first number
 *   in what it shows). A number that is not on the stage, or shows a dash or only words, reads as 0.
 * - Before: the readings of the 2 s up to the moment the set-up is applied (the last one is taken just before
 *   it). In list order, experiment 1 has only the one reading of the empty stage at time 0.
 * - After: the readings of the last 2 s of the wait.
 * - Each is the mean of its 8 readings without the highest and the lowest one, so one odd reading cannot decide.
 *
 * KINDS AND MARGINS: a move counts when it is at least the margin m. The kind is judged on what the number shows
 * in the two windows; "a quarter of before" is a quarter of its size, whatever its sign.
 *   percentage     shown with % ("43%")                     m = 10 points (a percentage is already relative)
 *   rate           name has "/ s" or "/ min"                m = a quarter of before, and at least 0.5
 *   running total  a count that has not gone down at any    m = 1 (it does not wobble, so any change is a move)
 *                  reading of this run so far (Lost so far)
 *   count          any other whole number with no unit      m = a quarter of before, and at least 1
 *                  ("9", "4 of 4", "v12": Jobs waiting)
 *   measure        anything else (ms, s, $, MB, x,          m = a quarter of before, and at least two steps of
 *                  decimals)                                    its last shown digit (2 for "34 ms", 0.02 for "0.26 s")
 *   So a rate going from 0.1 to 0.2 is not up, and a percentage going from 40% to 80% always is.
 *
 * WHAT EACH `goes` MEANS
 *   up      after - before >= m
 *   down    before - after >= m
 *   stays   |after - before| < m          (exactly one of up, down and stays is true)
 *   zero    after is 0 (below 0.005): of the last 2 s, at most one reading may be above 0
 *   above   after > value
 *   below   after < value
 * `node` (a part id from scene.json) is required when the same name is on more than one part, as the engine's
 * own "Requests / s" and "Sent / s" often are.
 *
 * WRITING EXPECTATIONS
 * - Up, down and stays compare with the moment before the set-up. For a level the text gives ("about 4",
 *   "near 60 ms", "stays at 3 or 4") write above and below around it, with room for the wobble.
 * - In list order experiment 1 starts from the empty stage, where every number reads 0: give experiment 1 above,
 *   below and zero for levels, and up only for a number that starts from nothing and keeps climbing.
 * - Most rates count the last 3 s, so a rate reads 0 only 3 s after the last event: "falls to 0" needs a wait
 *   that covers it. Write below 0.5 for "nearly 0".
 * - A number that only ever shows words ("Yes", "idle") cannot be checked: its scenario can give the stat a `num`.
 * - A number that does one thing in list order and another from a fresh start (a cache that is cold in one and
 *   warm in the other) gets no expectation rather than a forced one; make the words true for both (Caching 5).
 * - Pick thresholds that hold for many seeds, not just these three: try 20 or 40 in a probe before you commit.
 * - A failure names the topic, experiment, order and seed and gives before, after, change and margin. To look
 *   closer, run new SimEngine(scene, seed) yourself, stepped by 1/60 s, with the same set-ups.
 */

const SEEDS = [1, 2, 3]
const FRAME = 1 / 60
const FRAMES_PER_READING = 15
const WINDOW_FRAMES = 120
const WARM_UP = 12
const NO_WAIT = 10

type Order = 'list order' | 'fresh start'
type Kind = 'percentage' | 'rate' | 'running total' | 'count' | 'measure'

/** One live number at one reading: what statNumber() makes of it, and what the stage shows (null: not shown). */
interface Value {
  n: number
  shown: string | null
}
interface Reading {
  frame: number
  /** By part and name, for the names the topic's expectations use. */
  values: Map<string, Value>
}
/** An experiment inside a run: the frame its set-up was applied at, and the frame its wait ended at. */
interface Mark {
  index: number
  at: number
  end: number
}
interface Run {
  order: Order
  seed: number
  readings: Reading[]
  marks: Mark[]
}
/** Every name shown in a topic's runs: the parts it was on, and the part-and-name pairs that showed a number. */
interface Seen {
  parts: Map<string, Set<string>>
  numbered: Set<string>
}

const keyOf = (node: string | undefined, label: string) => `${node ?? ''}|${label}`

/** What "Set it up for me" does to the controls and the parts. */
function apply(setup: SolveStep[] | null, params: Params, failed: string[]) {
  for (const step of setup ?? []) {
    if ('set' in step) params = { ...params, ...step.set }
    else if ('fail' in step) failed = [...new Set([...failed, ...step.fail])]
    else if ('recover' in step) failed = failed.filter((id) => !step.recover.includes(id))
  }
  return { params, failed }
}

function simulate(l: Lesson, order: Order, seed: number, plan: number[], names: Set<string>, seen: Seen): Run {
  const engine = new SimEngine(l.scene, seed)
  let state = { params: controlDefaults(l.scene.sim), failed: [] as string[] }
  const readings: Reading[] = []
  const marks: Mark[] = []
  let frame = 0
  const read = () => {
    const values = new Map<string, Value>()
    for (const s of engine.drain().stats) {
      const key = keyOf(s.node, s.label)
      let parts = seen.parts.get(s.label)
      if (!parts) seen.parts.set(s.label, (parts = new Set()))
      parts.add(s.node ?? '')
      const n = statNumber(s)
      if (n !== undefined) seen.numbered.add(key)
      if (names.has(s.label)) values.set(key, { n: n ?? 0, shown: String(s.value) })
    }
    readings.push({ frame, values })
  }
  const run = (seconds: number) => {
    const frames = Math.round(seconds / FRAME)
    for (let k = 0; k < frames; k++) {
      engine.step(FRAME, { params: state.params, failed: state.failed, mission: null })
      frame++
      if (frame % FRAMES_PER_READING === 0) read()
    }
  }
  read()
  if (order === 'fresh start') run(WARM_UP)
  for (const index of plan) {
    const at = frame
    const setup = l.tries?.[index] ?? null
    state = apply(setup, state.params, state.failed)
    // As in the app (Challenges.tsx), a set-up with a spike step also starts a spike.
    if (setup?.some((step) => 'spike' in step)) engine.spike()
    run(l.experiments?.[index]?.wait ?? NO_WAIT)
    marks.push({ index, at, end: frame })
  }
  return { order, seed, readings, marks }
}

/** Every run a topic needs, made once and shared by its tests. */
const made = new Map<string, { runs: Run[]; seen: Seen }>()
function runsOf(l: Lesson) {
  const done = made.get(l.meta.id)
  if (done) return done
  const experiments = l.experiments ?? []
  const names = new Set(experiments.flatMap((e) => (e.expect ?? []).map((x) => x.stat)))
  const seen: Seen = { parts: new Map(), numbered: new Set() }
  const runs: Run[] = []
  for (const seed of SEEDS) {
    runs.push(simulate(l, 'list order', seed, experiments.map((_, i) => i), names, seen))
    for (const [i, e] of experiments.entries()) if (e.expect?.length) runs.push(simulate(l, 'fresh start', seed, [i], names, seen))
  }
  const result = { runs, seen }
  made.set(l.meta.id, result)
  return result
}

/** The mean without the highest and the lowest value. */
function trimmedMean(xs: number[]) {
  const sorted = [...xs].sort((a, b) => a - b)
  const kept = sorted.length >= 3 ? sorted.slice(1, -1) : sorted
  return kept.reduce((a, b) => a + b, 0) / Math.max(1, kept.length)
}

/** The readings of the 2 s that end at this frame. */
const windowAt = (run: Run, key: string, end: number) =>
  run.readings.filter((r) => r.frame > end - WINDOW_FRAMES && r.frame <= end).map((r) => r.values.get(key) ?? { n: 0, shown: null })

const NUMBER = /-?\d[\d,]*(?:\.\d+)?/
const UNIT = /^(ms|s|min|h|MB|GB|kB|KB|x)\b/

function kindOf(label: string, shown: string[], history: number[]): Kind {
  const texts = shown.filter((s) => NUMBER.test(s))
  if (texts.some((s) => /^\D*?-?\d[\d,]*(?:\.\d+)?\s*%/.test(s))) return 'percentage'
  if (/\/ (s|min)\b/.test(label)) return 'rate'
  const whole = texts.every((s) => {
    const [, lead, n, next] = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)\s*(\S*)/.exec(s)!
    return !n.includes('.') && !/[$£€]/.test(lead) && !UNIT.test(next)
  })
  if (!whole) return 'measure'
  for (let i = 1; i < history.length; i++) if (history[i] < history[i - 1]) return 'count'
  return 'running total'
}

/** Two steps of the last digit shown: 2 for "34 ms", 0.02 for "0.26 s". */
function twoSteps(shown: string[]) {
  let decimals = 0
  for (const s of shown) decimals = Math.max(decimals, NUMBER.exec(s)?.[0].split('.')[1]?.length ?? 0)
  return 2 * 10 ** -decimals
}

function marginOf(kind: Kind, before: number, shown: string[]) {
  const quarter = Math.abs(before) / 4
  switch (kind) {
    case 'percentage':
      return 10
    case 'rate':
      return Math.max(quarter, 0.5)
    case 'running total':
      return 1
    case 'count':
      return Math.max(quarter, 1)
    case 'measure':
      return Math.max(quarter, twoSteps(shown))
  }
}

const show = (n: number) => String(Math.round(n * 100) / 100)

/** Does this expectation hold for this experiment in this run? A sentence that says why not, when it does not. */
function judge(l: Lesson, e: Expectation, key: string, run: Run, mark: Mark): string | null {
  const beforeWindow = windowAt(run, key, mark.at)
  const afterWindow = windowAt(run, key, mark.end)
  const before = trimmedMean(beforeWindow.map((v) => v.n))
  const after = trimmedMean(afterWindow.map((v) => v.n))
  const shown = [...beforeWindow, ...afterWindow].flatMap((v) => (v.shown === null ? [] : [v.shown]))
  const history = run.readings.filter((r) => r.frame <= mark.end).map((r) => r.values.get(key)?.n ?? 0)
  const kind = kindOf(e.stat, shown, history)
  const m = marginOf(kind, before, shown)
  const change = after - before
  const value = e.value ?? NaN
  const verdicts: Record<Expectation['goes'], [boolean, string]> = {
    up: [change >= m, `a rise must be at least ${show(m)} (${kind})`],
    down: [-change >= m, `a fall must be at least ${show(m)} (${kind})`],
    stays: [Math.abs(change) < m, `staying means a change of less than ${show(m)} (${kind})`],
    zero: [Math.abs(after) < 0.005, 'after must be 0'],
    above: [after > value, `after must be above ${value}`],
    below: [after < value, `after must be below ${value}`],
  }
  const [ok, rule] = verdicts[e.goes] ?? [false, `"${e.goes}" is not a way a number goes`]
  if (ok) return null
  const where = e.node ? ` on ${e.node}` : ''
  const goes = e.value === undefined ? e.goes : `${e.goes} ${e.value}`
  const sign = change >= 0 ? '+' : ''
  return `${l.meta.id}, experiment ${mark.index + 1}, ${run.order}, seed ${run.seed}: "${e.stat}"${where} goes ${goes}. Before ${show(before)}, after ${show(after)}, change ${sign}${show(change)}; ${rule}.`
}

/** The part and name an expectation reads, or why it cannot be read. */
function locate(e: Expectation, seen: Seen): { key: string } | { problem: string } {
  const parts = [...(seen.parts.get(e.stat) ?? [])]
  if (e.node !== undefined) {
    if (!parts.includes(e.node)) return { problem: `"${e.stat}" is never shown on ${e.node}. It is on: ${parts.join(', ') || 'no part'}` }
    return { key: keyOf(e.node, e.stat) }
  }
  if (parts.length === 0) return { problem: `"${e.stat}" is not a live number of this topic` }
  if (parts.length > 1) return { problem: `"${e.stat}" is on several parts (${parts.join(', ')}): say which with "node"` }
  return { key: keyOf(parts[0] || undefined, e.stat) }
}

const topics = lessons.filter((l) => l.experiments).map((l) => [l.meta.id, l] as const)

describe('experiment claims', () => {
  it('every experiment of every topic has at least one expectation', () => {
    const missing = topics.flatMap(([id, l]) => (l.experiments ?? []).flatMap((e, i) => (e.expect?.length ? [] : [`${id}, experiment ${i + 1}`])))
    expect(missing, 'experiments with no "expect"').toEqual([])
  })

  it('a run can be replayed: the same seed gives the same numbers', () => {
    const differ: string[] = []
    for (const [id, l] of lessons.filter((x) => x.scene.sim).map((x) => [x.meta.id, x] as const)) {
      const trace = () => {
        const engine = new SimEngine(l.scene, 7)
        let state = { params: controlDefaults(l.scene.sim), failed: [] as string[] }
        const out: string[] = []
        for (const setup of [null, ...(l.tries ?? [])]) {
          state = apply(setup, state.params, state.failed)
          for (let k = 1; k <= 4 * 60; k++) {
            engine.step(FRAME, { params: state.params, failed: state.failed, mission: null })
            if (k % 60 === 0) out.push(JSON.stringify(engine.drain().stats))
          }
        }
        return out.join('\n')
      }
      if (trace() !== trace()) differ.push(id)
    }
    expect(differ, 'topics whose simulation does not replay: use ctx.rand(), never Math.random()').toEqual([])
  }, 120_000)
})

describe.each(topics)('experiment claims: %s', (_id, l) => {
  const expectations = (l.experiments ?? []).flatMap((e, i) => (e.expect ?? []).map((x) => [i, x] as const))

  it('names live numbers the topic shows, on parts that exist', () => {
    if (!expectations.length) return
    const parts = new Set(l.scene.nodes.map((n) => n.id))
    const { seen } = runsOf(l)
    const problems: string[] = []
    for (const [i, e] of expectations) {
      const at = `experiment ${i + 1}, "${e.stat}"`
      if (!['up', 'down', 'stays', 'zero', 'above', 'below'].includes(e.goes)) problems.push(`${at}: goes "${e.goes}" is not up, down, stays, zero, above or below`)
      const needsValue = e.goes === 'above' || e.goes === 'below'
      if (needsValue !== (typeof e.value === 'number' && Number.isFinite(e.value))) problems.push(`${at}: a value is given with above and below, and only with them`)
      if (e.node !== undefined && !parts.has(e.node)) problems.push(`${at}: scene.json has no part "${e.node}"`)
      const found = locate(e, seen)
      if ('problem' in found) problems.push(`${at}: ${found.problem}`)
      else if (!seen.numbered.has(found.key)) problems.push(`${at}: it never shows a number, so it cannot be checked`)
    }
    expect(problems, problems.join('\n')).toEqual([])
  }, 120_000)

  it('every expectation holds in list order and from a fresh start, for every seed', () => {
    if (!expectations.length) return
    const { runs, seen } = runsOf(l)
    const failures: string[] = []
    for (const [i, e] of expectations) {
      const found = locate(e, seen)
      if ('problem' in found) failures.push(`${l.meta.id}, experiment ${i + 1}: ${found.problem}`)
    }
    for (const run of runs) {
      for (const mark of run.marks) {
        for (const e of l.experiments?.[mark.index]?.expect ?? []) {
          const found = locate(e, seen)
          const failure = 'key' in found ? judge(l, e, found.key, run, mark) : null
          if (failure) failures.push(failure)
        }
      }
    }
    expect(failures, failures.join('\n')).toEqual([])
  }, 120_000)
})
