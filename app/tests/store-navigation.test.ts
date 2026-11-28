import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UiUpdate } from '@runeazy/learn-engine/sim/engine'
import { lessons } from '@runeazy/learn-content/lessons'
import { followAddress } from '../src/lib/address'
import { diveInside } from '../src/lib/dive'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { experimentWait } from '../src/lib/progress'
import { PLACE_FIELDS, WELCOME, addressOf, formatRoute, isNewPlace, lastAddress, openRoute, parseRoute, routeOf, samePlace } from '../src/lib/route'
import { SEARCH_ITEMS, searchRoute } from '../src/lib/search'
import { openSearchItem } from '../src/ui/bar/SearchSheet'
import { address, addressesSeen, browserAt, everyRoute, reset, storage, store, writes } from './support/app'

/**
 * Going somewhere is one thing: the store is written once and the Back button gets one entry. These tests use
 * the real store and the real code that keeps the address bar (lib/address.ts), with a stand-in for the browser.
 */
const app = () => store.getState()
const caching = lessons.find((l) => l.meta.id === 'caching')!
/** One update from the live system, as it arrives several times a second. */
const tick = (time: number): UiUpdate => ({ time, stats: [], loads: {}, cut: [], logs: [], terminal: [], config: null, mission: null, policyActive: false, policyError: null })

let stop: (() => void) | undefined
/** A visit that starts at an address: the browser, its storage, and the address bar being followed. */
function visit(hash: string, saved: { entered?: boolean; last?: string } = { entered: true }) {
  const kept = storage({ layout: JSON.stringify(saved) })
  reset()
  store.setState({ lastVisit: saved.last ?? '' })
  const browser = browserAt(hash)
  stop = followAddress(browser.bar)
  return { browser, kept }
}

beforeEach(reset)
afterEach(() => {
  stop?.()
  stop = undefined
  vi.unstubAllGlobals()
})

describe('going to an address', () => {
  it('is one write to the store, and shows exactly that place, for every address there is', () => {
    const routes = everyRoute()
    expect(routes.length).toBeGreaterThan(4000)
    for (const route of routes) {
      reset()
      const wanted = formatRoute(route)
      // A part of home lives in its own small store (lib/homePlace.ts): the app store may not move at all.
      if (route.home) {
        app().navigate(route)
        expect(address(), wanted).toBe(wanted)
        expect(parseRoute(wanted), wanted).toEqual(route)
        continue
      }
      const seen = addressesSeen(() => expect(writes(() => app().navigate(route)), wanted).toBe(1))
      // The address changes once, straight to the place asked for: nothing in between is ever on screen.
      expect(seen, wanted).toEqual(wanted === '/learn' ? [] : [wanted])
      expect(routeOf(app()), wanted).toEqual(route)
      expect(parseRoute(wanted), wanted).toEqual(route)
    }
  })

  it('leads to the nearest place that exists when the address names something that does not', () => {
    const first = (id: string) => lessons.find((l) => l.meta.id === id)!
    const to = (hash: string) => {
      reset()
      app().navigate(parseRoute(hash))
      return address()
    }
    expect(to('/learn/topic/nope/try')).toBe('/learn')
    expect(to('/learn/topic/dns')).toBe('/learn/topic/dns/ideas/list')
    expect(to('/learn/topic/dns/quiz/3')).toBe('/learn/topic/dns/quiz')
    expect(to('/learn/topic/dns/inside/zzz/99')).toBe(`/learn/topic/dns/inside/${first('dns').inside![0].id}/1`)
    expect(to('/learn/topic/dns/ideas/no-such-idea')).toBe('/learn/topic/dns/ideas/overview')
    expect(to('/learn/topic/dns/examples/no-such-example/2')).toMatch(/^\/learn\/topic\/dns\/examples\//)
    expect(to('/learn/topic/dns/real/99')).toBe('/learn/topic/dns/real')
    // An address that cannot even be read names nothing: it is the home page, not an error.
    expect(to('#/%E0%A4%A/try')).toBe('/learn')
    expect(to('#/dns/watch/%E0%A4%A')).toMatch(/^\/learn\/topic\/dns\/examples\//)
  })

  it('opens another topic from scratch, and finds the open topic as it was left', () => {
    app().navigate({ lessonId: 'caching', path: 'try' })
    const key = Object.keys(app().params)[0]
    const fresh = app().params[key]
    app().setParam(key, 'changed by the learner')
    app().navigate({})
    expect(app()).toMatchObject({ home: true, lessonId: 'caching' })
    // Back into the same topic: what the learner did there is still there.
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(app().params[key]).toBe('changed by the learner')
    // Another topic, and back: it starts from scratch.
    app().navigate({ lessonId: 'dns', path: 'try' })
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(app().params[key]).toBe(fresh)
  })

  it('goes to the home page and its sections, and leaves the topic open underneath', () => {
    app().navigate({ lessonId: 'caching', path: 'quiz' })
    app().navigate({ realm: 'real' })
    expect(app()).toMatchObject({ home: true, realm: 'real', lessonId: 'caching' })
    expect(address()).toBe('/real-systems')
    app().navigate({ realm: 'canvas' })
    expect(address()).toBe('/design-canvas')
    app().navigate({})
    expect(app()).toMatchObject({ home: true, realm: 'design' })
    expect(address()).toBe('/learn')
  })

  it('leaves the landing page, in the same single write, and remembers that the visitor has been in', () => {
    const kept = storage()
    app().setLanding(true)
    expect(address()).toBe(WELCOME)
    expect(writes(() => app().navigate({ lessonId: 'caching', path: 'inside' }))).toBe(1)
    expect(app().landing).toBe(false)
    expect(address()).toMatch(/^\/learn\/topic\/caching\/inside\//)
    expect(kept.prefs().entered).toBe(true)
  })
})

describe('one move by the visitor is one write to the store', () => {
  it('a search result, of every kind there is', () => {
    expect(SEARCH_ITEMS.length).toBeGreaterThan(3000)
    // Results outside the topics (subjects, products, Build a cloud, cases) open a place on home: one write, to home.
    for (const item of SEARCH_ITEMS.filter((i) => i.to)) {
      reset()
      expect(writes(() => openSearchItem(item)), item.context).toBeLessThanOrEqual(1)
      expect(app().home || !app().lessonId, `${item.kind}: ${item.context}`).toBe(true)
    }
    for (const item of SEARCH_ITEMS.filter((i) => !i.to)) {
      reset()
      const wanted = searchRoute(item)
      const seen = addressesSeen(() => expect(writes(() => openSearchItem(item)), item.context).toBe(1))
      expect(seen.length, `${item.kind}: ${item.context}`).toBe(1)
      expect(routeOf(app()), `${item.kind}: ${item.context}`).toMatchObject(JSON.parse(JSON.stringify(wanted)))
    }
  })

  it('a result found while another topic is open', () => {
    app().navigate({ lessonId: 'dns', path: 'quiz' })
    const item = SEARCH_ITEMS.find((i) => i.kind === 'step' && i.lessonId === 'caching' && i.step === 2)!
    expect(addressesSeen(() => openSearchItem(item))).toEqual([formatRoute(searchRoute(item))])
  })

  it('a real system opened from the map of real systems (it used to pass through the topic\'s idea)', () => {
    app().navigate({ realm: 'real' })
    expect(addressesSeen(() => openRoute({ lessonId: 'load-balancer', path: 'real' }))).toEqual(['/learn/topic/load-balancer/real'])
  })

  it('"look inside" on a part', () => {
    vi.stubGlobal('document', { querySelector: () => null })
    app().navigate({ lessonId: 'caching', path: 'watch' })
    const view = caching.inside![1]
    expect(addressesSeen(() => expect(writes(() => diveInside(view.part)), 'writes').toBe(1))).toEqual([`/learn/topic/caching/inside/${caching.inside!.find((v) => v.part === view.part)!.id}/1`])
    // With the code asked for, the drawer is open in the same write.
    app().goPath('try')
    expect(writes(() => diveInside(view.part, true))).toBe(1)
    expect(app().insideCode).toBe(true)
  })

  it('another step of the topic, another example, another idea, another look inside', () => {
    app().navigate({ lessonId: 'caching', path: 'learn' })
    for (const move of [() => app().ideaGoto(2), () => app().goPath('watch'), () => app().walkExample(1), () => app().goPath('real'), () => app().goPath('try'), () => app().goPath('quiz'), () => app().goPath('inside'), () => app().insideGoto(0, 2)]) {
      expect(addressesSeen(() => expect(writes(move)).toBe(1)).length).toBe(1)
    }
  })
})

describe('the address bar and the Back button', () => {
  it('starts where the address says, before anything is drawn', () => {
    const { browser } = visit('/learn/topic/caching/try')
    // The store is at the topic as soon as the address is being followed: the home page is never what is on screen.
    expect(app()).toMatchObject({ home: false, landing: false, lessonId: 'caching' })
    expect(address()).toBe('/learn/topic/caching/try')
    expect(browser.entries).toEqual(['/learn/topic/caching/try'])
  })

  it('opens an exact experiment from its list and takes Back to the same list', () => {
    const list = '/learn/topic/caching/try/list'
    const experiment = '/learn/topic/caching/try/experiment/3'
    const { browser } = visit(list)
    expect(app().outline).toBe(true)
    app().navigate(parseRoute(experiment))
    expect(app()).toMatchObject({ outline: false, playing: false, practice: { kind: 'experiment', index: 2 } })
    expect(browser.entries).toEqual([list, experiment])
    expect(browser.go(-1)).toBe(true)
    expect(app().outline).toBe(true)
    expect(address()).toBe(list)
    expect(browser.go(1)).toBe(true)
    expect(app().practice).toEqual({ kind: 'experiment', index: 2 })
  })

  it('keeps the selected experiment URL when its readings are ready', () => {
    const experiment = '/learn/topic/caching/try/experiment/1'
    const { browser } = visit(experiment)
    app().setGuess('caching', 0, caching.guesses![0]!.answer)
    app().setUpExperiment(0)
    app().watchExperiment(experimentWait(caching, 0))
    expect(app().progress.caching?.experiments).toContain(0)
    expect(app().playing).toBe(false)
    expect(browser.entries).toEqual([experiment])
  })

  it('starts on Learn at both the bare address and the retired welcome address', () => {
    // The bare site, for a visitor who has been in before, is Learn: the address is written out.
    expect(visit('').browser.entries).toEqual(['/learn'])
    expect(app()).toMatchObject({ home: true, landing: false })
    stop?.()
    const { browser } = visit(WELCOME)
    expect(app()).toMatchObject({ home: true, landing: false })
    expect(browser.entries).toEqual(['/learn'])
  })

  it('says where it is when the address names something that does not exist, without adding an entry', () => {
    // The old topic URL opens the Idea list.
    const { browser } = visit('/learn/topic/dns')
    const dns = address()
    expect(dns).toBe('/learn/topic/dns/ideas/list')
    expect(browser.entries).toEqual([dns])
    browser.type('/learn/topic/no-such-topic/quiz')
    expect(browser.entries).toEqual([dns, '/learn'])
    expect(app().home).toBe(true)
  })

  it('adds one entry for one move, and Back and Forward land on the places that were seen', () => {
    const { browser } = visit('/learn')
    const seen = ['/learn']
    /** Do something the visitor does; it is a new place for the Back button, or a new address for the place they are in. */
    const move = (how: 'new place' | 'same place', act: () => void) => {
      act()
      if (how === 'new place') seen.push(address())
      else seen[seen.length - 1] = address()
      expect(browser.entries, `after ${act}`).toEqual(seen)
    }
    move('new place', () => app().navigate({ realm: 'real' }))
    move('new place', () => openRoute({ lessonId: 'caching', path: 'real' }))
    // A step the visitor chose, within an example, the real system or a look inside, is a place too: Back shows the
    // step before it. Explicit replacement updates the entry that is open.
    move('new place', () => app().walkNext())
    move('new place', () => app().goPath('learn'))
    move('new place', () => app().ideaGoto(1))
    move('same place', () => app().navigate({ lessonId: 'caching', path: 'learn', example: ideasOf(lessons.find(l => l.meta.id === 'caching')!)[3].id }, { replace: true }))
    move('new place', () => app().goPath('try'))
    move('new place', () => app().goPath('quiz'))
    move('new place', () => app().goPath('watch'))
    move('new place', () => app().walkNext())
    move('new place', () => app().walkGoto(3))
    move('new place', () => app().walkExample(1))
    move('new place', () => app().walkGoto(2))
    move('new place', () => app().goPath('real'))
    move('new place', () => app().goPath('inside'))
    move('new place', () => app().insideGoto(3))
    move('new place', () => app().insideGoto(0, 2))
    move('new place', () => openSearchItem(SEARCH_ITEMS.find((i) => i.kind === 'concept' && i.lessonId === 'dns')!))
    move('new place', () => app().navigate({}))
    expect(seen.length).toBe(19)
    expect(seen).toContain('/learn/topic/caching/real/1')
    expect(seen).toContain('/learn/topic/caching/try')

    // Back, all the way: every entry is a place that was on screen, and it is on screen again.
    for (let i = seen.length - 2; i >= 0; i--) {
      expect(browser.go(-1)).toBe(true)
      expect(address(), `Back to ${seen[i]}`).toBe(seen[i])
      expect(browser.entries).toEqual(seen)
    }
    expect(browser.go(-1)).toBe(false)
    for (let i = 1; i < seen.length; i++) {
      expect(browser.go(1)).toBe(true)
      expect(address(), `Forward to ${seen[i]}`).toBe(seen[i])
      expect(browser.entries).toEqual(seen)
    }
    // Going somewhere new from the middle drops what was ahead, as a browser does.
    browser.go(-1)
    browser.go(-1)
    app().navigate({ realm: 'canvas' })
    expect(browser.entries).toEqual([...seen.slice(0, -2), '/design-canvas'])
  })

  it('a move that asks to replace rewrites the entry it is on', () => {
    const { browser } = visit('/learn/topic/caching/try')
    app().navigate({ lessonId: 'caching', path: 'quiz' }, { replace: true })
    expect(browser.entries).toEqual(['/learn/topic/caching/quiz'])
    app().navigate({ lessonId: 'dns', path: 'quiz' })
    expect(browser.entries).toEqual(['/learn/topic/caching/quiz', '/learn/topic/dns/quiz'])
  })

  it('does not write over an address the browser has just gone to', () => {
    const { browser } = visit('/learn/topic/caching/try')
    app().goPath('quiz')
    browser.move(-1)
    // The browser is back at Try and has not said so yet. Something moves in the store meanwhile.
    app().goPath('inside')
    expect(browser.entries).toEqual(['/learn/topic/caching/try', '/learn/topic/caching/quiz'])
    browser.say()
    expect(address()).toBe('/learn/topic/caching/try')
    expect(browser.entries).toEqual(['/learn/topic/caching/try', '/learn/topic/caching/quiz'])
  })

  it('a first visit opens Learn without a welcome history entry', () => {
    const { browser } = visit('/', {})
    expect(app()).toMatchObject({ landing: false, home: true })
    expect(browser.entries).toEqual(['/learn'])
  })

  it('Back from a topic returns to Learn', () => {
    const { browser } = visit('', {})
    openRoute({ lessonId: 'caching', path: 'inside' })
    expect(browser.entries).toEqual(['/learn', address()])
    browser.go(-1)
    expect(app()).toMatchObject({ landing: false, home: true })
  })

  it('a first visit by a link to a topic does not show the landing page', () => {
    visit('/learn/topic/dns/quiz', {})
    expect(app()).toMatchObject({ landing: false, home: false, lessonId: 'dns' })
  })

  it('stops following when asked', () => {
    const { browser } = visit('/learn')
    stop?.()
    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(browser.entries).toEqual(['/learn'])
    browser.type('/learn/topic/dns/quiz')
    expect(address()).toBe('/learn/topic/caching/try')
  })
})

describe('the place to continue from', () => {
  it('is only ever a place in a topic, and is saved only when it has changed', () => {
    const { browser, kept } = visit('/learn')
    const before = kept.count.writes
    app().navigate({ realm: 'real' })
    expect(kept.prefs().last).toBeUndefined()
    expect(kept.count.writes).toBe(before)

    app().navigate({ lessonId: 'caching', path: 'try' })
    expect(kept.prefs().last).toBe('/learn/topic/caching/try')
    expect(kept.count.writes).toBe(before + 1)
    // The same place again: nothing is written.
    app().navigate({ lessonId: 'caching', path: 'try' })
    app().selectNode(caching.scene.nodes[0].id)
    expect(kept.count.writes).toBe(before + 1)

    // Going home and returning through history must keep the last topic.
    app().navigate({})
    browser.go(-1)
    expect(address()).toBe('/learn/topic/caching/try')
    browser.go(1)
    expect(address()).toBe('/learn')
    expect(kept.prefs().last).toBe('/learn/topic/caching/try')

    // One move is one place saved: nothing on the way to it.
    app().navigate({ realm: 'real' })
    const writesBefore = kept.count.writes
    openRoute({ lessonId: 'load-balancer', path: 'real' })
    expect(kept.prefs().last).toBe('/learn/topic/load-balancer/real')
    expect(kept.count.writes).toBe(writesBefore + 1)
  })

  it('is not the landing page when Back leads there from a topic', () => {
    const { browser, kept } = visit(WELCOME)
    openRoute({ lessonId: 'dns', path: 'quiz' })
    expect(browser.entries).toEqual(['/learn', '/learn/topic/dns/quiz'])
    browser.go(-1)
    expect(app()).toMatchObject({ home: true, landing: false })
    expect(kept.prefs().last).toBe('/learn/topic/dns/quiz')
  })

  it('is saved for a visit that starts in a topic, unless that is where the last visit ended', () => {
    const first = visit('/learn/topic/caching/quiz', { entered: true, last: '/learn/topic/dns/try' })
    expect(first.kept.prefs().last).toBe('/learn/topic/caching/quiz')
    stop?.()
    const again = visit('/learn/topic/caching/quiz', { entered: true, last: '/learn/topic/caching/quiz' })
    expect(again.kept.count.writes).toBe(0)
  })

  it('costs nothing while the live system runs: no storage, no history, for its updates', () => {
    const { browser, kept } = visit('/learn/topic/caching/try')
    const before = { ...kept.count }
    const was = app()
    for (let i = 1; i <= 50; i++) app().applyUi(tick(i * 0.12))
    expect(app().historyAt).toBeGreaterThan(0)
    expect(samePlace(was, app())).toBe(true)
    expect(kept.count).toEqual(before)
    expect(browser.entries).toEqual(['/learn/topic/caching/try'])
  })

  it('"Continue" leads to the topic still open under the home page, or else to where the last visit ended', () => {
    store.setState({ lastVisit: '/learn/topic/dns/inside/zone-lookup/3' })
    expect(lastAddress(app())).toBe('/learn/topic/dns/inside/zone-lookup/3')
    app().navigate({ lessonId: 'caching', path: 'watch', example: caching.walkthroughs[1].id, step: 2 })
    const left = address()
    app().navigate({})
    expect(address()).toBe('/learn')
    expect(lastAddress(app())).toBe(left)
    // Continuing is one move, back to exactly that place.
    expect(addressesSeen(() => app().navigate(parseRoute(lastAddress(app()))))).toEqual([left])
  })
})

describe('what the address is worked out from', () => {
  it('is the place and nothing else: the fields a follower of the address compares', () => {
    const read = new Set<string>()
    const watched = () => new Proxy(app(), { get: (state, key: string) => (read.add(key), state[key as keyof typeof state]) })
    for (const route of [{}, { realm: 'real' as const }, ...everyRoute().filter((r) => r.lessonId === 'caching')]) {
      app().navigate(route)
      addressOf(watched())
    }
    app().setLanding(true)
    addressOf(watched())
    expect([...read].sort()).toEqual([...PLACE_FIELDS].sort())
  })

  it('a new place for the Back button is every move the visitor makes to another address; replacement rewrites the current entry', () => {
    const moved = (act: () => void) => {
      const before = app()
      act()
      return isNewPlace(before, app())
    }
    expect(moved(() => app().navigate({ lessonId: 'caching', path: 'watch' }))).toBe(true)
    expect(moved(() => app().walkNext())).toBe(true)
    expect(moved(() => app().walkGoto(2))).toBe(true)
    expect(moved(() => app().walkBack())).toBe(true)
    expect(moved(() => app().walkExample(1))).toBe(true)
    expect(moved(() => app().goPath('learn'))).toBe(true)
    expect(moved(() => app().ideaGoto(1))).toBe(true)
    expect(moved(() => app().goPath('inside'))).toBe(true)
    expect(moved(() => app().insideGoto(1))).toBe(true)
    expect(moved(() => app().insideGoto(0, 1))).toBe(true)
    expect(moved(() => app().navigate({ realm: 'real' }))).toBe(true)
    expect(moved(() => app().navigate({ realm: 'canvas' }))).toBe(true)
    expect(moved(() => app().navigate({}, { replace: true }))).toBe(false)
    expect(moved(() => app().setLanding(true))).toBe(true)
    expect(moved(() => app().applyUi(tick(1)))).toBe(false)
  })

  it('names every idea of every topic', () => {
    for (const lesson of lessons) for (const idea of ideasOf(lesson)) expect(formatRoute({ lessonId: lesson.meta.id, path: 'learn', example: idea.id })).toBe(`/learn/topic/${lesson.meta.id}/ideas/${idea.id}`)
  })
})

describe("home's Review", () => {
  it('opens the quiz at the first question missed, as an attempt that counts nothing, in one write', async () => {
    const { reset, store, writes, address } = await import('./support/app')
    reset()
    expect(writes(() => store.getState().reviewQuiz('caching', 2))).toBe(1)
    expect(store.getState().quizAttempt).toEqual({ at: 2, tries: {}, scored: true, review: true })
    expect(address()).toBe('/learn/topic/caching/quiz')
  })
})
