import { describe, expect, it } from 'vitest'
import { courseTopic } from '../src/lib/course'
import { andList, canExplain, companyColumns, continueOf, plainText, practiseWords, reviewOf, stopOf, understandWords, whenAgo, type Resume } from '../src/lib/home'
import { emptyProgress, type Progress } from '../src/lib/progress'
import { companies } from '../src/lib/realWorld'

const caching = courseTopic('caching')!.lesson
const progress: Progress = { caching: { ...emptyProgress(), experiments: [0], earlier: { learn: true } } }

describe('home: Continue', () => {
  it('resumes Try it at the first experiment not done, with its task and what comes after it', () => {
    const c = continueOf('/learn/topic/caching/try', progress)!
    expect(c.id).toBe('caching')
    expect(c.item).toBe('Experiment 2 of 5')
    expect(c.task).toBe('Drag Cache size to 40 items.')
    expect(c.stop).toBe('See')
    expect(c.position).toEqual(['Caching', 'Try it', 'Experiment 2 of 5'])
    expect(c.large).toBe('Caching: experiment 2 of 5')
    expect(c.then?.lead).toBe('Experiment 3 of 5:')
    expect(c.then?.rest).toBe('Turn off Cache enabled.')
    expect(c.watch).toEqual(['Cache hit rate', 'Database reads / s'])
    expect(c.route).toEqual({ lessonId: 'caching', path: 'try' })
  })

  it('takes the stop of the loop from what was remembered, while that experiment is still to do', () => {
    const resume: Resume = { topic: 'caching', experiment: 1, stop: 'Watch', at: 2, since: 1 }
    expect(continueOf('/learn/topic/caching/try', progress, resume)?.stop).toBe('Watch')
    // Remembered for another topic, or for an experiment done since: not used.
    expect(continueOf('/learn/topic/caching/try', progress, { ...resume, topic: 'dns' })?.stop).toBe('See')
    expect(continueOf('/learn/topic/caching/try', { caching: { ...emptyProgress(), experiments: [0, 1] } }, resume)?.item).toBe('Experiment 3 of 5')
  })

  it('resumes the Sandbox when that is where the learner was, with experiments still to do', () => {
    const resume: Resume = { topic: 'caching', experiment: -1, stop: 'Do', at: 2, since: 1, sandbox: true }
    const c = continueOf('/learn/topic/caching/try', progress, resume)!
    expect(c.item).toBe('Sandbox')
    expect(c.large).toBe('Caching: the Sandbox')
    expect(c.sandbox).toBe(true)
    // A Sandbox remembered on another topic does not move this one.
    expect(continueOf('/learn/topic/caching/try', progress, { ...resume, topic: 'dns' })?.item).toBe('Experiment 2 of 5')
  })

  it('resumes the Sandbox once every experiment is done, and then the quiz', () => {
    const all = { caching: { ...emptyProgress(), experiments: [0, 1, 2, 3, 4] } }
    const c = continueOf('/learn/topic/caching/try', all)!
    expect(c.item).toBe('Sandbox')
    expect(c.then).toEqual({ lead: 'Quiz:', rest: `${caching.quiz.length} questions` })
  })

  it('resumes an idea, an example or a view by its place in the topic', () => {
    const idea = continueOf('/learn/topic/caching/ideas/overview', progress)!
    expect(idea.item).toMatch(/^Idea 1 of \d+$/)
    expect(idea.task).toBe('Overview')
    expect(idea.then?.lead).toMatch(/^Idea 2 of \d+:$/)
    const ex = caching.walkthroughs[1]
    expect(continueOf(`/learn/topic/caching/examples/${ex.id}/2`, progress)?.task).toBe(ex.title)
    expect(continueOf('/learn/topic/caching/quiz', progress)?.large).toBe('Caching: the quiz')
    expect(continueOf('/learn/topic/caching/real', progress)?.task).toMatch(/Memcache/)
  })

  it('has nothing to resume without an address, or for one that names no topic', () => {
    expect(continueOf('', progress)).toBeUndefined()
    expect(continueOf('/learn', progress)).toBeUndefined()
    expect(continueOf('/learn/topic/no-such-topic/try', progress)).toBeUndefined()
  })

  it('works out the loop\'s stop from the guess and the settle', () => {
    expect(stopOf({ guessNeeded: true, guessed: false, held: 0, done: false })).toBe('Predict')
    expect(stopOf({ guessNeeded: true, guessed: true, held: 0, done: false })).toBe('Do')
    expect(stopOf({ guessNeeded: false, guessed: false, held: 0, done: false })).toBe('Do')
    expect(stopOf({ guessNeeded: true, guessed: true, held: 3, done: false })).toBe('Watch')
    expect(stopOf({ guessNeeded: true, guessed: true, held: 3, done: true })).toBe('Why')
  })

  it('says when, in words', () => {
    const now = new Date(2026, 10, 16, 10).getTime()
    expect(whenAgo(now - 60_000, now)).toBe('today')
    expect(whenAgo(new Date(2026, 10, 15, 23).getTime(), now)).toBe('yesterday')
    expect(whenAgo(new Date(2026, 10, 12, 9).getTime(), now)).toBe('4 days ago')
  })
})

describe('home: Review', () => {
  it('lists the questions missed at the first try in the last finished attempt', () => {
    const p = { ...emptyProgress(), quiz: { attempts: 1, best: 1, passed: false, last: [true, false, false, false] } }
    expect(reviewOf(caching, p)).toEqual([1, 2, 3])
    expect(reviewOf(caching, { ...p, quiz: { ...p.quiz, last: [true, true, true, true] } })).toEqual([])
    expect(reviewOf(caching, undefined)).toEqual([])
    // An attempt saved for a quiz that has changed length since is not read.
    expect(reviewOf(caching, { ...p, quiz: { ...p.quiz, last: [false] } })).toEqual([])
  })
})

describe('home: the words of the doors and By company', () => {
  it('names what each door holds, and the ideas a topic explains', () => {
    expect(practiseWords(caching)).toBe('5 experiments, a quiz')
    expect(understandWords(caching)).toMatch(/^\d+ ideas, \d+ examples$/)
    const can = canExplain(caching)
    expect(can.names).not.toContain('Overview')
    expect(canExplain(caching, 2).names.length).toBe(2)
    expect(andList(['A', 'B', 'C'])).toBe('A, B and C')
    expect(andList(['A'])).toBe('A')
    expect(plainText('Drag **Cache size** to 40 items.')).toBe('Drag Cache size to 40 items.')
  })

  it('packs 81 companies: those with two systems or more in three columns, then one system each', () => {
    const all = companies().map((c) => ({ name: c.name, ids: c.topics }))
    const { columns, singles } = companyColumns(all)
    expect(columns.length).toBe(3)
    expect(columns.flat().length + singles.length).toBe(81)
    expect(singles.every((c) => c.ids.length === 1)).toBe(true)
    expect(columns.flat().every((c) => c.ids.length >= 2)).toBe(true)
    expect(columns.flat().concat(singles).reduce((n, c) => n + c.ids.length, 0)).toBe(371)
    expect(columns[0][0].name).toBe('Teaching models')
  })
})

describe('the resume record knows the Sandbox', () => {
  it('saves the Sandbox as a place of its own', async () => {
    const { reset, store } = await import('./support/app')
    const { stopNow } = await import('../src/ui/home/resume')
    reset()
    store.getState().navigate({ lessonId: 'caching', path: 'try' })
    store.getState().openSandbox()
    expect(stopNow(store.getState(), null)).toEqual({ topic: 'caching', experiment: -1, stop: 'Do', sandbox: true })
  })
})
