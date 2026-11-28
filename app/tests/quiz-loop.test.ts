import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { getLesson } from '@runeazy/learn-content/lessons'
import { QuizLoop } from '../src/ui/quiz/QuizLoop'
import { visibleEvidence } from '../src/ui/quiz/QuizEvidence'
import {
  canPick,
  chartOf,
  doItYourself,
  evidenceSentence,
  honestLine,
  ideaOf,
  missedOf,
  mostMoved,
  watchedNames,
  nextWords,
  questionLoop,
  quizCounts,
  quizOrder,
  replayDo,
  replayFlag,
  replaySetup,
  restoreSetup,
  shortName,
} from '../src/lib/quizLoop'

const caching = getLesson('caching')!
const quiz = caching.quiz
const q2 = quiz[1] // answer 3

it('keeps the original input table accessible after a quiz switches to its live replay', () => {
  const lesson = getLesson('aws-ec2')!
  const q = lesson.quiz[0]
  const tries = { 0: [q.answer] }
  const order = quizOrder(lesson.quiz, tries)
  const loop = questionLoop(q, tries[0])
  expect(q.replay).toBeTruthy()
  expect(visibleEvidence(q, loop.settled)).toBeUndefined()
  const html = renderToStaticMarkup(createElement(QuizLoop, { now: {
    lesson, quiz: lesson.quiz, at: 0, item: order[0], pos: 0, q, loop, order, tries, retry: {},
  } }))
  expect(html).toContain('Review the evidence behind this replay')
  expect(html).toContain(q.evidence!.title)
  for (const row of q.evidence!.rows) {
    for (const cell of row) expect(html).toContain(`>${cell}<`)
  }
})

describe('one question: first answer, one Think again, second answer, then the right one', () => {
  it('opens on the first answer with every option open', () => {
    const loop = questionLoop(q2, [])
    expect(loop.phase).toBe('first')
    expect(loop.settled).toBe(false)
    expect(loop.options.every((o) => o.state === 'open')).toBe(true)
  })

  it('a right first answer settles it and is the only answer that counts', () => {
    const loop = questionLoop(q2, [3])
    expect(loop).toMatchObject({ phase: 'right', settled: true, rightFirst: true, reveal: false })
    expect(loop.options.map((o) => o.state)).toEqual(['rest', 'rest', 'rest', 'right'])
    expect(loop.options[3].mark).toBe('Right')
  })

  it('a wrong first answer gives one Think again: that option is marked and closed, the others stay open', () => {
    const loop = questionLoop(q2, [2])
    expect(loop.phase).toBe('think')
    expect(loop.options[2]).toEqual({ state: 'wrong', mark: 'First answer' })
    expect([0, 1, 3].every((j) => canPick(loop, j))).toBe(true)
    expect(canPick(loop, 2)).toBe(false)
  })

  it('right after Think again: settled, but not right first time', () => {
    const loop = questionLoop(q2, [2, 3])
    expect(loop).toMatchObject({ phase: 'right', settled: true, rightFirst: false })
    expect(loop.options[2].mark).toBe('First answer')
    expect(loop.options[3].mark).toBe('Right')
  })

  it('wrong twice: the right one is shown (05), and there is no third answer', () => {
    const loop = questionLoop(q2, [2, 1])
    expect(loop).toMatchObject({ phase: 'revealed', settled: true, rightFirst: false, reveal: true })
    expect(loop.options.map((o) => [o.state, o.mark])).toEqual([
      ['rest', undefined],
      ['wrong', 'After Think again'],
      ['wrong', 'First answer'],
      ['right', 'Right'],
    ])
    expect([0, 1, 2, 3].some((j) => canPick(loop, j))).toBe(false)
    // Once the store holds the right answer too (written on Next), nothing is left to write.
    expect(questionLoop(q2, [2, 1, 3]).reveal).toBe(false)
    expect(questionLoop(q2, [2, 1, 3]).phase).toBe('revealed')
  })
})

describe('the order, and what counts', () => {
  const tries = { 0: [1], 1: [2, 1, 3], 2: [0], 3: [2] }

  it('a question missed comes back after the last', () => {
    expect(missedOf(quiz, tries)).toEqual([1])
    expect(quizOrder(quiz, tries).map((i) => `${i.question + 1}${i.again ? ' again' : ''}`)).toEqual(['1', '2', '3', '4', '2 again'])
  })

  it('the quiz counts when every question has a right first answer: the first time or when it came back; Think again never counts', () => {
    expect(quizCounts(quiz, tries, {})).toBe(false)
    expect(quizCounts(quiz, { ...tries, 1: [2, 3] }, {})).toBe(false)
    expect(quizCounts(quiz, tries, { 1: [3] })).toBe(true)
    expect(quizCounts(quiz, tries, { 1: [0, 3] })).toBe(false)
    expect(quizCounts(quiz, { 0: [1], 1: [3], 2: [0], 3: [2] }, {})).toBe(true)
  })

  it('the honest line says it as 05 does', () => {
    const line = honestLine(quiz, { 0: [1], 1: [2, 1] })
    expect(line.bold + line.rest).toBe('1 right first time, 1 to look at again. Question 2 comes back after question 4; the quiz counts when all four are right.')
    expect(honestLine(quiz, {}).bold).toBe('Nothing answered yet.')
    const done = honestLine(quiz, tries, { 1: [3] })
    expect(done.bold + done.rest).toBe('3 right first time, 1 to look at again. Question 2 right when it came back. The quiz counts.')
  })
})

describe('the title block of the quiz', () => {
  it('Next names the next question by its idea, and Then the one after (DESIGN.md 3)', () => {
    const order = quizOrder(quiz, { 0: [1], 1: [2, 1] })
    expect(nextWords(caching, order, 1)).toEqual({
      small: 'Next: Question 3 of 4',
      large: 'About idea 4, LRU eviction',
      then: { lead: 'Question 4 of 4,', rest: 'then question 2 again' },
    })
    expect(nextWords(caching, order, 3)?.small).toBe('Next: Question 2 again')
    expect(nextWords(caching, order, 4)).toBeUndefined()
  })

  it('See names the idea: idea 2, Cache-aside, with its scenes and messages', () => {
    expect(ideaOf(caching, q2)).toMatchObject({ index: 1, id: 'cache-aside', term: 'Cache-aside' })
    expect(ideaOf(caching, { idea: 'Not an idea' })).toBeUndefined()
  })
})

describe('the replay', () => {
  const replay = q2.replay!

  it('is one set-up: every part back, the experiment, the traffic preset, the failure', () => {
    expect(replaySetup(caching, replay)).toEqual([
      { recover: caching.scene.nodes.map((n) => n.id) },
      { set: { cacheOn: true } },
      { fail: ['cache'] },
      { set: { rps: 10 } },
      { fail: ['cache'] },
    ])
  })

  it('puts the learner\'s own settings back in one set-up', () => {
    expect(restoreSetup(caching, { params: { cacheOn: false, rps: 3 }, failed: ['db'] })).toEqual([
      { recover: caching.scene.nodes.map((n) => n.id) },
      { set: { cacheOn: false, rps: 3 } },
      { fail: ['db'] },
    ])
  })

  it('says Do, the flag line and Do it yourself in words', () => {
    expect(replayDo(caching, replay)).toBe('Set up as in experiment 4, at Rush hour: Fail cache.')
    expect(shortName(caching, 'db')).toBe('database')
    expect(shortName(caching, 'app')).toBe('App Server')
    expect(replayFlag(caching, replay, 1, 10)).toEqual(['Replay of question 2', 'Rush hour, 10 requests a second'])
    expect(doItYourself(caching, q2)).toEqual({ experiment: 3, say: 'Fail Cache (Redis) on the live system' })
    expect(doItYourself(caching, { ...quiz[0], replay: null })).toEqual({ experiment: 0, say: 'Press Reset, then watch the cache fill from empty.' })
  })
})

describe('the evidence', () => {
  const r = (key: string, n: number, shown: string, label = key) => ({ key, label, n, shown })

  it('makes the sentence of 05 from the numbers', () => {
    expect(evidenceSentence(r('db', 2.1, '2.1', 'Database reads / s'), r('db', 10, '10.0', 'Database reads / s'), 10)).toBe(
      'Database reads / s rose from 2.1 to 10.0: every one of the 10 requests a second.',
    )
    expect(evidenceSentence(r('h', 80, '80%', 'Cache hit rate'), r('h', 0, '0%', 'Cache hit rate'))).toBe('Cache hit rate fell from 80% to 0%.')
    expect(evidenceSentence(r('i', 15, '15 / 15', 'Items in cache'), r('i', 15, '15 / 15', 'Items in cache'))).toBe('Items in cache stayed at 15.')
    expect(evidenceSentence(r('db', 2, '2.0', 'Database reads / s'), r('db', 6, '6.0', 'Database reads / s'), 10)).toBe('Database reads / s rose from 2.0 to 6.0.')
  })

  it('picks the next most moved number, never A', () => {
    const before = [r('a', 2.1, '2.1'), r('hit', 80, '80%'), r('sent', 4, '4'), r('flat', 3, '3')]
    const now = [r('a', 10, '10.0'), r('hit', 0, '0%'), r('sent', 10, '10'), r('flat', 3, '3')]
    expect(mostMoved(before, now, 'a')?.key).toBe('hit')
    expect(mostMoved(before, [r('a', 10, '10'), r('flat', 3, '3')], 'a')).toBeUndefined()
  })

  it('prefers the numbers the topic watches: a cache failure pairs the reads with the hit rate, not the item count', () => {
    const before = [r('db', 2.1, '2.1', 'Database reads / s'), r('hit', 80, '80%', 'Cache hit rate'), r('items', 15, '15 / 15', 'Items in cache')]
    const now = [r('db', 9.3, '9.3', 'Database reads / s'), r('hit', 0, '0%', 'Cache hit rate'), r('items', 0, '0 / 15', 'Items in cache')]
    const watched = watchedNames(getLesson('caching')!)
    expect(watched.indexOf('Cache hit rate')).toBeLessThan(watched.indexOf('Items in cache'))
    expect(mostMoved(before, now, 'db', watched)?.label).toBe('Cache hit rate')
    // 9.3 of 10 a second is every request, still arriving.
    expect(evidenceSentence(before[0], now[0], 10)).toBe('Database reads / s rose from 2.1 to 9.3: every one of the 10 requests a second.')
  })

  it('draws a chart with the move marked', () => {
    const chart = chartOf([1, 1, 1, 5, 5], 160, 52, 2)!
    expect(chart.d.startsWith('M0.0 ')).toBe(true)
    expect(chart.move).toBe(80)
    expect(chartOf([1], 160, 52)).toBeUndefined()
  })
})
