import { beforeEach, describe, expect, it } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import { COURSE } from '../src/lib/course'
import { realSystems, sameCompany } from '../src/lib/realWorld'
import { pathSteps, stepOrder } from '../src/lib/path'
import { formatRoute, lastAddress, openPlace, parseRoute } from '../src/lib/route'
import { pathNow } from '../src/store/useAppStore'
import { goOn, goTopic } from '../src/lib/next'
import { addressesSeen, reset, store, writes } from './support/app'

/**
 * What the screens may and may not do, held for every screen, so a rebuilt screen keeps to it: they read where
 * the learner is only through the store's selectors, and a button's click is one store write.
 */
const app = () => store.getState()

describe('the screens read position only through the selectors', () => {
  // Every view, the 3D stage's components and the app shell.
  const sources = import.meta.glob<string>(['../src/ui/**/*.tsx', '../../packages/learn-engine/src/**/*.tsx', '../src/App.tsx'], { query: '?raw', import: 'default', eager: true })

  it('finds the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(40)
  })

  // walkNow, insideNow, walkthroughNow, pathNow and playedNow clamp what they give; the raw fields are kept in
  // range too (tests/store-position.test.ts checks every one after every move), but a view reads only the
  // selectors, so the place it shows is the one the address and the step navigation show (H2). Whatever the name
  // of the state: `walks` is not written at all, and `inside` is read only from a topic's own data (its views).
  function rawReads(source: string): string[] {
    const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
    const walks = code.match(/\bwalks\b/g) ?? []
    const offData = [...code.matchAll(/[\w$)\]]+\??\.inside\b/g)].map((m) => m[0]).filter((m) => !/^(?:\w*[lL]esson|l|lessonId\))\??\./.test(m))
    const taken = code.match(/\{[^{}]*\binside\b[^{}]*\}\s*=\s*(?:useAppStore|[\w.]*getState\(\)|get\(\)|s|st|state)\b|useAppStore\(\s*\(\s*\{[^}]*\binside\b/g) ?? []
    return [...walks, ...offData, ...taken]
  }

  it.each(Object.keys(sources))('%s does not read the raw walks or inside', (file) => {
    expect(rawReads(sources[file]), file).toEqual([])
  })

  it('the check catches the spellings a rebuilt screen might use, and lets a topic\'s own views through', () => {
    for (const line of ['useAppStore((st) => st.walks.watch)', 'const { walks } = useAppStore()', 'useAppStore(({ inside }) => inside.view)', 'const { inside } = useAppStore.getState()', 'useAppStore((x) => x.inside.view)', 'get().inside'])
      expect(rawReads(line), line).not.toEqual([])
    for (const line of ['lesson.inside?.[0]', 'getLesson(s.lessonId)?.inside', 'topicLesson.inside', 'function Caption({ lesson, inside }: Props) {}'])
      expect(rawReads(line), line).toEqual([])
  })
})

describe('a click is one write', () => {
  beforeEach(reset)
  const released = COURSE

  // Next follows stepOrder now (the Next/Then table of DESIGN.md 3), not the order of the step tabs: changed on purpose.
  it('"Next" from every released step goes to the next released step or topic with one write', () => {
    for (const [i, { id, lesson }] of released.entries()) {
      for (const from of pathSteps(lesson)) {
        app().navigate({ lessonId: id, path: from })
        if (pathNow(app()) !== from) continue
        const steps = stepOrder(lesson)
        const step = steps[steps.indexOf(from) + 1]
        const topic = released[i + 1]
        if (!step && !topic) continue
        const seen = addressesSeen(() => expect(writes(() => goOn(lesson, from)), `${id} ${from}`).toBe(1))
        expect(seen.length, `${id} ${from}`).toBe(1)
        if (step) expect(pathNow(app()), `${id} ${from}`).toBe(step)
        else expect(seen[0], `${id} ${from}`).toBe(`/learn/topic/${topic!.id}/ideas/list`)
      }
    }
  })

  /** One click: exactly one write and one new address, which is `to`. */
  function oneMove(click: () => void, to: string, say: string) {
    const seen = addressesSeen(() => expect(writes(click), say).toBe(1))
    expect(seen.length, say).toBe(1)
    expect(seen[0], say).toMatch(new RegExp(`^${to}(?:/|$)`))
  }

  it('the topic arrows skip unreleased topics and stop at either end', () => {
    for (const [i, { id, lesson }] of released.entries()) {
      for (const from of pathSteps(lesson)) {
        for (const [by, to] of [[-1, released[i - 1]], [1, released[i + 1]]] as const) {
          app().navigate({ lessonId: id, path: from })
          if (to) oneMove(() => goTopic(id, by), `/learn/topic/${to.id}`, `${id} ${from} ${by}`)
          else expect(writes(() => goTopic(id, by)), `${id} ${by}`).toBe(0)
        }
      }
    }
  })

  it('a place opened from the map, Start on the home page or the landing page: every topic, and every real system', () => {
    for (const lesson of lessons) {
      const id = lesson.meta.id
      reset()
      oneMove(() => openPlace(id), formatRoute({ lessonId: id, path: 'learn' }), `map ${id}`)
      reset()
      app().setLanding(true)
      oneMove(() => openPlace(id), formatRoute({ lessonId: id, path: 'learn' }), `landing ${id}`)
      expect(app().landing).toBe(false)
    }
    for (const sys of realSystems()) {
      reset()
      app().navigate({ realm: 'real' })
      oneMove(() => openPlace(sys.id, true), formatRoute({ lessonId: sys.id, path: 'real' }), `real map ${sys.id}`)
    }
  })

  it('"More from this company", from every real system to each other one of its company', () => {
    let tried = 0
    for (const sys of realSystems()) {
      for (const other of sameCompany(sys.id)) {
        app().navigate({ lessonId: sys.id, path: 'real', step: 2 })
        oneMove(() => openPlace(other.id, true), formatRoute({ lessonId: other.id, path: 'real' }), `${sys.id} to ${other.id}`)
        tried++
      }
    }
    expect(tried).toBeGreaterThan(0)
  })

  it('"Back to" on the home page returns to exactly the place that was left, from every step of every topic', () => {
    for (const lesson of lessons) {
      for (const from of pathSteps(lesson)) {
        app().navigate({ lessonId: lesson.meta.id, path: from })
        const here = formatRoute(parseRoute(lastAddress(app())))
        app().navigate({})
        oneMove(() => app().navigate(parseRoute(lastAddress(app()))), here, `${lesson.meta.id} ${from}`)
      }
    }
  })
})
