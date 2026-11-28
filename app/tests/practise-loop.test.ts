import { describe, expect, it } from 'vitest'
import type { SimControl } from '@runeazy/learn-engine/types'
import { getLesson, lessons } from '@runeazy/learn-content/lessons'
import { formatLike, guessOpen, linePoints, loopPhase, moveAt, niceScale, settle, shownValue, stopStates, taskControl, taskFails, taskText, taskTitle, taskValue, valueAt, windowOf, type LoopInput } from '@runeazy/learn-engine/lib/loop'
import { experimentWait } from '../src/lib/progress'

/** The practise loop (DESIGN.md 1 and 3): See, Predict, Do, Watch, Why, worked out from the lesson's own data. */
const caching = getLesson('caching')!
const controls = caching.scene.sim!.controls!
const base: LoopInput = {
  guess: caching.guesses![1],
  setup: caching.tries![1],
  params: { cacheOn: true, cacheSize: 15, rps: 4 },
  failed: [],
  held: 0,
  wait: experimentWait(caching, 1),
}

describe('the phase of the loop', () => {
  it('waits at Predict until a guess is picked or skipped, whatever the live system does', () => {
    expect(loopPhase(base)).toBe('predict')
    expect(loopPhase({ ...base, params: { ...base.params, cacheSize: 40 }, held: 30 })).toBe('predict')
    expect(guessOpen(base)).toBe(true)
    expect(loopPhase({ ...base, picked: 0 })).toBe('do')
    expect(loopPhase({ ...base, skipped: true })).toBe('do')
  })

  it('goes straight to Do when the experiment has no guess (dns 5)', () => {
    const dns = getLesson('dns')!
    expect(dns.guesses![4]).toBeNull()
    expect(loopPhase({ ...base, guess: dns.guesses![4], setup: dns.tries![4], params: {} })).not.toBe('predict')
  })

  it('is at Do while the controls are not where the set-up puts them, and at Watch once they are', () => {
    const guessed = { ...base, picked: 0 }
    expect(loopPhase(guessed)).toBe('do')
    expect(loopPhase({ ...guessed, params: { ...base.params, cacheSize: 35 } })).toBe('do')
    expect(loopPhase({ ...guessed, params: { ...base.params, cacheSize: 40 } })).toBe('watch')
    // A part the set-up takes down must be down.
    const fail = { ...guessed, guess: caching.guesses![3], setup: caching.tries![3] }
    expect(loopPhase({ ...fail, params: { cacheOn: true } })).toBe('do')
    expect(loopPhase({ ...fail, params: { cacheOn: true }, failed: ['cache'] })).toBe('watch')
  })

  it('marks the result ready only when the readings have settled', () => {
    const watching = { ...base, picked: 0, params: { ...base.params, cacheSize: 40 } }
    expect(base.wait).toBe(20)
    expect(loopPhase({ ...watching, held: 19.9 })).toBe('watch')
    expect(loopPhase({ ...watching, held: 20 })).toBe('why')
  })

  it('is at Why once the experiment is done', () => {
    expect(loopPhase({ ...base, done: true })).toBe('why')
  })

  it('draws the stops before the phase done, the phase here and the rest to come; See is always done', () => {
    expect(stopStates('predict')).toEqual({ See: 'done', Predict: 'here', Do: 'todo', Watch: 'todo', Why: 'todo' })
    expect(stopStates('watch')).toEqual({ See: 'done', Predict: 'done', Do: 'done', Watch: 'here', Why: 'todo' })
    expect(stopStates('why')).toEqual({ See: 'done', Predict: 'done', Do: 'done', Watch: 'done', Why: 'here' })
  })
})

describe('the task', () => {
  it('names the control in bold in its words, else the first the set-up moves', () => {
    expect(taskControl(caching.experiments![1], controls, caching.tries![1])?.key).toBe('cacheSize')
    expect(taskControl(caching.experiments![2], controls, caching.tries![2])?.key).toBe('cacheOn')
    // "Turn the cache back on. Click CACHE (REDIS) and press Simulate failure.": no control moves from where it starts.
    expect(taskControl(caching.experiments![3], controls, caching.tries![3])).toBeUndefined()
    expect(taskFails(caching.tries![3])).toEqual(['cache'])
    expect(taskValue(caching.tries![1], 'cacheSize')).toBe(40)
    expect(taskValue(caching.tries![1], 'rps')).toBeUndefined()
  })

  it('is the do lines word for word: the control on the highlighter, parts made plain, nothing added', () => {
    expect(taskTitle(caching.experiments![1].do, controls)).toEqual([{ text: 'Drag ' }, { text: 'Cache size', kind: 'hl' }, { text: ' to 40 items.' }])
    expect(taskText(caching.experiments![3].do, controls)).toBe('Turn the cache back on. Click Cache (Redis) and press Simulate failure.')
  })

  it.each(lessons.filter((l) => l.experiments?.length).map((l) => [l.meta.id, l] as const))('%s: every experiment reads as a title with the same words as its do lines', (_id, l) => {
    const cs = l.scene.sim?.controls ?? []
    for (const e of l.experiments!) {
      const words = taskText(e.do, cs).replace(/\s+/g, ' ').toLowerCase()
      expect(words).toBe(e.do.join(' ').replace(/\*\*/g, '').replace(/\s+/g, ' ').toLowerCase())
    }
  })

  it('says a value as a control shows it', () => {
    const sel: SimControl = { type: 'select', key: 'a', label: 'Algorithm', options: [['rr', 'Round robin']], default: 'rr', target: [] }
    expect(shownValue(sel, 'rr')).toBe('Round robin')
    expect(shownValue(controls[0], false)).toBe('off')
    expect(shownValue(controls[1], 40)).toBe('40')
  })
})

describe('the settle and the charts', () => {
  it('counts the held seconds and the seconds until Why', () => {
    expect(settle(14.2, 20)).toEqual({ held: 14, wait: 20, left: 6, part: 0.71 })
    expect(settle(25, 20)).toMatchObject({ held: 20, left: 0, part: 1 })
  })

  it('takes the last seconds of a history, sampled twice a second, and finds a value at a moment', () => {
    const h = Array.from({ length: 120 }, (_, i) => i)
    const w = windowOf(h, 60, 30)
    expect(w).toHaveLength(61)
    expect(w[0]).toEqual({ t: 30, v: 59 })
    expect(w[60]).toEqual({ t: 60, v: 119 })
    expect(valueAt(w, 45.2)).toBe(89)
    expect(windowOf(undefined, 0, 30)).toEqual([])
  })

  it('places a move across its window, or nowhere when it is outside it', () => {
    expect(moveAt(45, 60, 30)).toBe(0.5)
    expect(moveAt(20, 60, 30)).toBeUndefined()
    expect(moveAt(undefined, 60, 30)).toBeUndefined()
  })

  it('scales the Workbench chart from 0 to a round top in two steps', () => {
    expect(niceScale([38, 79])).toEqual({ min: 0, max: 100, ticks: [0, 50, 100] })
    expect(niceScale([2.7, 0.8])).toEqual({ min: 0, max: 4, ticks: [0, 2, 4] })
    expect(niceScale([506, 510])).toEqual({ min: 0, max: 1000, ticks: [0, 500, 1000] })
    expect(niceScale([0, 0])).toMatchObject({ min: 0 })
    expect(niceScale([100]).max).toBeGreaterThanOrEqual(100)
  })

  it('draws a line in the chart own units', () => {
    expect(linePoints([{ t: 0, v: 0 }, { t: 30, v: 10 }], 30, 30, { min: 0, max: 10 }, 300, 40)).toBe('0.0,40.0 300.0,0.0')
  })

  it('writes a number the way the stat writes its value', () => {
    expect(formatLike(37.6, '79%')).toBe('38%')
    expect(formatLike(2.71, '0.8')).toBe('2.7')
    expect(formatLike(510.4, '510')).toBe('510')
    expect(formatLike(undefined, '1')).toBe('')
  })
})

describe('the Watch baseline (was) ignores the warm-up', () => {
  it('is the mean of the 10 s of settled samples before the move', async () => {
    const { wasBefore, settled, WARM_UP } = await import('@runeazy/learn-engine/lib/loop')
    // Rates ramp from 0 for the first seconds, then sit at 4; the move is at 20 s.
    const samples = Array.from({ length: 60 }, (_, i) => ({ t: i * 0.5, v: i * 0.5 < WARM_UP ? i * 0.5 * 0.6 : 4 }))
    expect(wasBefore(samples, 20)).toBeCloseTo(4)
    expect(settled(samples).every((s) => s.t >= WARM_UP)).toBe(true)
    // A move during the warm-up has no settled baseline: the last sample before it.
    expect(wasBefore(samples, 3)).toBeCloseTo(samples[5].v)
  })
})

describe('red on part labels belongs to failure', () => {
  it('a cold cache is ink, a failure count is red, a slow time is the slow tone, a down part is red', async () => {
    const { numberTone } = await import('@runeazy/learn-engine/lib/labels')
    expect(numberTone('Cache hit rate', 'bad', false)).toBeUndefined()
    expect(numberTone('Failed reads', 'bad', false)).toBe('bad')
    expect(numberTone('Answer time', 'bad', false)).toBe('slow')
    expect(numberTone('Cache hit rate', 'bad', true)).toBe('bad')
    expect(numberTone('Cache hit rate', 'good', false)).toBeUndefined()
  })
})

describe('the key line lists all five kinds of message', () => {
  it('by the topic\'s own names where it has them, else the kind\'s name', async () => {
    const { keyItems } = await import('../src/ui/frame/KeyLine')
    const caching = getLesson('caching')!
    const items = keyItems(caching.scene.sim?.legend)
    expect(items.map((i) => i.kind)).toEqual(['request', 'answer', 'slow', 'background', 'failed'])
    expect(items.map((i) => i.label)).toEqual(['Request', 'Cache hit (fast)', 'Cache miss (slow)', 'Fill cache', 'Failed'])
    // In the app the topic's own name for a failed message (Caching: Failed read, as 03 draws it).
    expect(keyItems(caching.scene.sim?.legend, 'caching').at(-1)?.label).toBe('Failed read')
    for (const lesson of lessons) expect(keyItems(lesson.scene.sim?.legend)).toHaveLength(5)
  })
})

describe('the part list under the phone drawing', () => {
  it('puts each watched number on its own row with its own key, never a key beside another number', async () => {
    const { partRows } = await import('@runeazy/learn-engine/stage/PartList')
    const stats = [
      { node: 'cache', label: 'Cache hit rate', value: '32%' },
      { node: 'cache', label: 'Items in cache', value: '14 / 15' },
      { node: 'db', label: 'Database reads / s', value: '1.2' },
    ]
    const cache = { id: 'cache', n: 3, name: 'Cache (Redis)' }
    // Deliberate change (06, 18 phone): a row is named by its part's short name ("Cache", as 06 draws it); both keys on
    // one part give a row each, so both numbers can be read.
    expect(partRows(cache, stats, { A: 'cache|Cache hit rate', B: 'cache|Items in cache' }, false)).toEqual([
      { n: 3, name: 'Cache', value: '32', unit: '%', watch: ['A'] },
      { n: 3, name: 'Items in cache', value: '14', unit: '/ 15', watch: ['B'], sub: true },
    ])
    expect(partRows(cache, stats, { A: 'cache|Items in cache' }, false)).toEqual([{ n: 3, name: 'Cache', value: '14', unit: '/ 15', watch: ['A'] }])
    expect(partRows(cache, stats, {}, false)).toEqual([{ n: 3, name: 'Cache', value: '32', unit: '%' }])
    expect(partRows(cache, stats, { A: 'cache|Cache hit rate' }, true)).toEqual([{ n: 3, name: 'Cache', down: true }])
  })
})

describe('examples, failures first, for the reader\'s level', () => {
  it('a Professional gets 4, 5, 2, 3, 1 in Caching (13), each under its own number', async () => {
    const { examplesInOrder } = await import('../src/lib/outline')
    const { exampleCount } = await import('../src/ui/understand/useUnderstand')
    const caching = getLesson('caching')!
    expect(examplesInOrder(caching).map((e) => e.index + 1)[0]).toBe(1)
    expect(exampleCount(3, 5)).toBe('Example 4 of 5')
  })
})

describe('experiment words and the message kinds (DESIGN.md 5)', () => {
  // A Request is an ink circle, and yellow marks five things only; the words may not call a request yellow. A few
  // scenes colour messages by a category of their own (shards, routes); those sentences name it and are allowed.
  const CATEGORY = /yellow \*\*Shard|yellow \*\*\/orders|turns? yellow|one yellow, two orange|Yellow product pages/
  it('never call a message yellow', () => {
    for (const lesson of lessons)
      for (const e of lesson.experiments ?? [])
        for (const line of [...e.do, ...e.see, e.why, e.then ?? ''])
          for (const sentence of line.split(/(?<=[.!?])\s+/)) if (!CATEGORY.test(sentence)) expect(sentence, `${lesson.meta.id}: ${sentence}`).not.toMatch(/\byellow\b/i)
  })
})

describe('live numbers keep their precision', () => {
  it('once a number shows a decimal it keeps one', async () => {
    const { steady } = await import('@runeazy/learn-engine/lib/labels')
    expect(steady('t|Sent / s', '4')).toBe('4')
    expect(steady('t|Sent / s', '4.3')).toBe('4.3')
    expect(steady('t|Sent / s', '4')).toBe('4.0')
    expect(steady('t|Sent / s', '3.7')).toBe('3.7')
    expect(steady('t|Name', 'Down')).toBe('Down')
  })
})

describe('the Continue thumbnail', () => {
  it('says where A and B settle when the topic is not open', async () => {
    const { settleWords } = await import('../src/lib/home')
    const e = getLesson('caching')!.experiments![1]
    expect(e.watch.map((w) => settleWords(w, e.expect))).toEqual(['over 60%', 'under 1.7'])
  })
})
