import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEVELS } from '@runeazy/learn-engine/types'
import { lessons } from '@runeazy/learn-content/lessons'
import { followAddress } from '../src/lib/address'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { fitInside } from '../src/lib/inside'
import { pathSteps, stageLesson, type PathStep } from '../src/lib/path'
import { WELCOME, addressOf, formatRoute, parseRoute, routeOf, type Route } from '../src/lib/route'
import { WALK_START, fitWalk, within, type WalkState } from '@runeazy/learn-engine/lib/walkthrough'
import { insideNow, pathNow, playedNow, walkNow, walkthroughNow, type AppState } from '../src/store/useAppStore'
import { address, addressesSeen, browserAt, everyRoute, reset, routesOf, seeded, storage, store, writes } from './support/app'
import { LABS_SHOWN } from '@runeazy/learn-content/lessons/labs'

/**
 * Where the learner is inside a topic. Its ideas, its examples, the real system and the looks inside each keep a
 * place of their own, every step can be reached from every other, and nothing can point past the end of a list.
 */
const app = () => store.getState()
const STEPS: PathStep[] = ['learn', 'watch', 'real', 'inside', 'try', 'quiz']
const caching = lessons.find((l) => l.meta.id === 'caching')!
const open = (path: PathStep, lessonId = 'caching') => app().navigate({ lessonId, path })

beforeEach(reset)
afterEach(() => vi.unstubAllGlobals())

describe('a place of its own for each thing a topic plays', () => {
  it('the examples open on their own place, not on where the ideas were (it used to be read as an example and a step)', () => {
    const ideas = ideasOf(caching)
    open('learn')
    // The last idea: there are more ideas than examples, so as an example it does not exist.
    app().ideaGoto(ideas.length - 1)
    expect(ideas.length).toBeGreaterThan(caching.walkthroughs.length)
    app().walkNext()
    app().walkArrived()
    app().goPath('try')
    app().goPath('watch')
    // None was started: the overview of the first example.
    expect(address()).toBe(`/learn/topic/caching/examples/${caching.walkthroughs[0].id}`)
    app().goPath('quiz')
    app().goPath('watch')
    expect(address()).toBe(`/learn/topic/caching/examples/${caching.walkthroughs[0].id}`)
  })

  it('the examples are found where they were left, from any step', () => {
    open('watch')
    app().walkExample(2)
    app().walkGoto(3)
    const left = address()
    expect(left).toBe(`/learn/topic/caching/examples/${caching.walkthroughs[2].id}/4`)
    for (const away of STEPS.filter((s) => s !== 'watch')) {
      app().goPath(away)
      expect(routeOf(app()).path, away).toBe(away)
      app().goPath('watch')
      expect(address(), `back from ${away}`).toBe(left)
    }
  })

  it('returning to the ideas resumes the idea the learner was on', () => {
    open('learn')
    app().ideaGoto(3)
    const left = address()
    expect(left).toBe(`/learn/topic/caching/ideas/${ideasOf(caching)[3].id}`)
    for (const away of STEPS.filter((s) => s !== 'learn')) {
      app().goPath(away)
      app().goPath('learn')
      expect(address(), `back from ${away}`).toBe(left)
    }
  })

  it('the real system and the looks inside are found where they were left', () => {
    open('real')
    app().walkNext()
    app().walkGoto(3)
    expect(address()).toBe('/learn/topic/caching/real/4')
    app().goPath('inside')
    app().insideGoto(0, 2)
    app().insideGoto(4)
    const inside = address()
    expect(inside).toBe(`/learn/topic/caching/inside/${caching.inside![2].id}/5`)
    for (const away of STEPS.filter((s) => s !== 'real' && s !== 'inside')) {
      app().goPath(away)
      app().goPath('real')
      expect(address(), `real, back from ${away}`).toBe('/learn/topic/caching/real/4')
      app().goPath(away)
      app().goPath('inside')
      expect(address(), `inside, back from ${away}`).toBe(inside)
    }
  })

  it('in every topic, the last step of the real system followed by Play and the examples shows a step that exists', () => {
    for (const lesson of lessons) {
      reset()
      const real = lesson.real?.walk
      if (!real) continue
      open('real', lesson.meta.id)
      app().walkNext()
      app().walkGoto(real.steps.length - 1)
      app().goPath('try')
      app().goPath('watch')
      expect(address(), lesson.meta.id).toBe(`/learn/topic/${lesson.meta.id}/examples/${lesson.walkthroughs[0].id}`)
    }
  })
})

describe('the six steps of a topic', () => {
  it('can each be reached from each of the others, in every topic', () => {
    for (const lesson of lessons) {
      const steps = pathSteps(lesson)
      for (const from of steps) {
        for (const to of steps) {
          reset()
          open(from, lesson.meta.id)
          app().goPath(to)
          expect(routeOf(app()).path, `${lesson.meta.id}: ${from} to ${to}`).toBe(to)
        }
      }
    }
  })

  it('and Back between any two of them works', () => {
    storage({ layout: JSON.stringify({ entered: true }) })
    const browser = browserAt('/learn/topic/caching/ideas')
    const stop = followAddress(browser.bar)
    const seen = [address()]
    // Every pair of steps, one after the other: learn, watch, learn, real, ... each a new entry.
    for (const from of STEPS) {
      for (const to of STEPS) {
        if (from === to) continue
        for (const step of [from, to]) {
          if (routeOf(app()).path === step) continue
          app().goPath(step)
          seen.push(address())
        }
      }
    }
    expect(browser.entries).toEqual(seen)
    expect(seen.length).toBeGreaterThan(40)
    for (let i = seen.length - 2; i >= 0; i--) {
      browser.go(-1)
      expect(address(), `Back from ${seen[i + 1]} to ${seen[i]}`).toBe(seen[i])
    }
    for (let i = 1; i < seen.length; i++) {
      browser.go(1)
      expect(address(), `Forward from ${seen[i - 1]} to ${seen[i]}`).toBe(seen[i])
    }
    expect(browser.entries).toEqual(seen)
    stop()
  })

  it('an address shows exactly its place from anywhere else in the topic, not only from the home page, in one write', () => {
    for (const lesson of lessons) {
      reset()
      const routes = routesOf(lesson.meta.id)
      // In order, then back to front: so each kind of place is reached from the kind after it as well.
      for (const route of [...routes, ...[...routes].reverse()]) {
        const wanted = formatRoute(route)
        const was = address()
        // One write, and the address changes once, straight to the place (not at all when it is already there).
        const seen = addressesSeen(() => expect(writes(() => app().navigate(route)), wanted).toBe(1))
        expect(seen, `${was} to ${wanted}`).toEqual(was === wanted ? [] : [wanted])
        expect(formatRoute(routeOf(app())), wanted).toBe(wanted)
      }
    }
  })

  it('going to the address of where the learner is changes nothing', () => {
    open('watch')
    app().walkExample(1)
    app().walkNext()
    app().walkNext()
    app().walkArrived()
    const before = app()
    app().navigate(parseRoute(address()))
    expect(app().walks).toBe(before.walks)
  })
})

describe('the first time in a step, and coming back to it', () => {
  it('The topic opens the first idea paused and keeps the current idea when returning', () => {
    open('try')
    app().goPath('learn')
    expect(walkNow(app())).toMatchObject({ example: 0, overview: false, playing: false })
    app().walkNext()
    app().ideaGoto(2)
    app().goPath('try')
    // Nothing plays in a step that is not on screen.
    expect(Object.values(app().walks).some((w) => w.playing || w.moving)).toBe(false)
    app().goPath('learn')
    expect(walkNow(app())).toMatchObject({ example: 2, playing: false })
  })

  it('the examples open on the first one, until one has been chosen', () => {
    const dns = lessons.find((l) => l.meta.id === 'dns')!
    open('learn', 'dns')
    app().goPath('watch')
    expect(address()).toBe(`/learn/topic/dns/examples/${dns.walkthroughs[0].id}`)
    // Once the learner has been in the examples, coming back keeps the one they chose.
    app().walkExample(1)
    app().goPath('quiz')
    app().goPath('watch')
    expect(address()).toBe(`/learn/topic/dns/examples/${dns.walkthroughs[1].id}`)
  })

  it('an idea opened from another step waits there, and is the idea on screen when the learner goes to the ideas', () => {
    open('watch')
    app().ideaGoto(4)
    expect(app().walks.learn).toMatchObject({ example: 4, playing: false })
    expect(routeOf(app()).path).toBe('watch')
    app().goPath('learn')
    expect(address()).toBe(`/learn/topic/caching/ideas/${ideasOf(caching)[4].id}`)
  })

  // Hands-on labs are not shown yet (LABS_SHOWN), so there is no code lab to come back to.
  it.skipIf(!LABS_SHOWN)('Play comes back to the code lab when that is where the learner was, from any step', () => {
    open('try', 'load-balancer')
    app().setStep('build')
    for (const away of STEPS.filter((s) => s !== 'try')) {
      app().goPath(away)
      // Only Play has a code lab to switch to.
      app().setStep('explore')
      expect(routeOf(app()).path, away).toBe(away)
      app().goPath('try')
      expect(app().step, `back from ${away}`).toBe('build')
    }
    app().setStep('explore')
    app().goPath('quiz')
    app().goPath('try')
    expect(app().step).toBe('explore')
    // Another topic starts at the things to try.
    app().setStep('build')
    open('try', 'caching')
    open('try', 'load-balancer')
    expect(app().step).toBe('explore')
    // A topic with no code lab has none to open.
    open('try', 'caching')
    app().setStep('build')
    expect(app().step).toBe('explore')
  })
})

describe('the live system keeps what the learner did, in every step of the topic', () => {
  it('leaving Play for Check, or for any other step, does not put the controls and the failed parts back', () => {
    open('try')
    const key = Object.keys(app().params)[0]
    const part = caching.scene.nodes.find((n) => n.failable)!.id
    app().setParam(key, 'set by the learner')
    app().toggleFailed(part)
    app().setPlaying(false)
    const epoch = app().simEpoch
    for (const away of STEPS.filter((s) => s !== 'try')) {
      app().goPath(away)
      expect(app().params[key], away).toBe('set by the learner')
      expect(app().failedNodes, away).toEqual([part])
      app().goPath('try')
      expect(app()).toMatchObject({ failedNodes: [part], playing: false, simEpoch: epoch })
      expect(app().params[key], `back from ${away}`).toBe('set by the learner')
    }
    // Another topic is a fresh start, and so is coming back from it.
    open('try', 'dns')
    expect(app().failedNodes).toEqual([])
    open('try')
    expect(app()).toMatchObject({ failedNodes: [], playing: false })
    expect(app().params[key]).not.toBe('set by the learner')
  })
})

describe('where the learner is has one source', () => {
  it('the step on screen is a step the topic has, set the one way that step is ever set', () => {
    const SET: Record<PathStep, [AppState['mode'], AppState['step'][]]> = {
      learn: ['walkthrough', ['idea']],
      watch: ['walkthrough', ['learn']],
      real: ['walkthrough', ['real']],
      inside: ['playground', ['inside']],
      try: ['playground', ['explore', 'build']],
      quiz: ['playground', ['quiz']],
    }
    for (const lesson of lessons) {
      for (const to of pathSteps(lesson)) {
        open(to, lesson.meta.id)
        const s = app()
        expect(pathNow(s), `${lesson.meta.id} ${to}`).toBe(to)
        expect(s.mode, `${lesson.meta.id} ${to}`).toBe(SET[to][0])
        expect(SET[to][1], `${lesson.meta.id} ${to}`).toContain(s.step)
        // The stage plays something exactly in the three steps that play: the screen cannot say another step than the bar.
        expect(Boolean(walkthroughNow(s)), `${lesson.meta.id} ${to}`).toBe(to === 'learn' || to === 'watch' || to === 'real')
        expect(routeOf(s).path).toBe(to)
      }
    }
  })
})

describe('a place brought within what exists', () => {
  const examples = caching.walkthroughs
  const at = (part: Partial<WalkState>): WalkState => ({ ...WALK_START, overview: false, ...part })

  it('is the same object when it already fits, so nothing is drawn again for it', () => {
    const walk = at({ example: 1, step: 2, sent: 1 })
    expect(fitWalk(walk, examples)).toBe(walk)
    expect(fitWalk(WALK_START, examples)).toBe(WALK_START)
    expect(fitWalk(walk, [])).toBe(walk)
    const inside = { view: 1, step: 2, playing: true }
    expect(fitInside(inside, caching.inside!)).toBe(inside)
  })

  it('is the nearest example, step and message that exists, and the same answer every time it is asked', () => {
    const far = at({ example: 99, step: 99, sent: 99, moving: true, playing: true })
    const fit = fitWalk(far, examples)
    expect(fit).toEqual({ example: examples.length - 1, overview: false, step: examples[examples.length - 1].steps.length - 1, sent: 0, moving: false, playing: false })
    expect(fitWalk(far, examples)).toBe(fit)
    // A step that exists with more messages sent than it has: the count is brought back, the rest is kept.
    const step = examples[0].steps.findIndex((s) => (s.packets?.length ?? 0) > 0)
    const packets = examples[0].steps[step].packets!.length
    expect(fitWalk(at({ step, sent: packets + 5, moving: true, playing: true }), examples)).toEqual(at({ step, sent: packets, moving: false, playing: true }))
    for (const bad of [-3, Number.NaN, -Infinity]) expect(fitWalk(at({ example: bad, step: bad, sent: bad }), examples)).toMatchObject({ example: 0, step: 0, sent: 0 })
    expect(within(2.9, 5)).toBe(2)
    expect(within(Infinity, 5)).toBe(4)
    expect(within(3, 0)).toBe(0)
    expect(fitInside({ view: 99, step: 99, playing: true }, caching.inside!)).toEqual({ view: caching.inside!.length - 1, step: 0, playing: false })
    expect(fitInside({ view: 0, step: 99, playing: false }, caching.inside!)).toEqual({ view: 0, step: caching.inside![0].steps.length - 1, playing: false })
  })

  it('is what every reader gets, even from a store that was written out of range', () => {
    open('watch')
    store.setState({ walks: { ...app().walks, watch: at({ example: 40, step: 40, sent: 40 }) }, inside: { view: 40, step: 40, playing: false } })
    const walk = walkNow(app())
    expect(caching.walkthroughs[walk.example].steps[walk.step]).toBeDefined()
    expect(walkNow(app())).toBe(walk)
    expect(walkthroughNow(app())).toBe(caching.walkthroughs[walk.example])
    expect(caching.inside![insideNow(app()).view].steps[insideNow(app()).step]).toBeDefined()
    expect(address()).toBe(`/learn/topic/caching/examples/${caching.walkthroughs[walk.example].id}/${walk.step + 1}`)
    // The next move writes the place that exists back to the store.
    app().walkBack()
    expect(app().walks.watch).toBe(walkNow(app()))
  })

  it('the moves themselves never write a place that does not exist', () => {
    open('watch')
    app().walkExample(99)
    expect(app().walks.watch.example).toBe(caching.walkthroughs.length - 1)
    app().walkGoto(99)
    expect(app().walks.watch.step).toBe(caching.walkthroughs[caching.walkthroughs.length - 1].steps.length - 1)
    app().walkGoto(-5)
    expect(app().walks.watch.step).toBe(0)
    app().walkReplay(99, 99)
    const walk = app().walks.watch
    const packets = walkthroughNow(app())!.steps[walk.step].packets?.length ?? 0
    expect(walk.sent).toBeLessThan(Math.max(1, packets))
    expect(walk.moving).toBe(packets > 0)
    app().goPath('learn')
    app().ideaGoto(99)
    expect(app().walks.learn.example).toBe(ideasOf(caching).length - 1)
    app().ideaGoto(-1)
    expect(app().walks.learn.example).toBe(0)
    app().goPath('inside')
    app().insideGoto(99, 99)
    expect(app().inside).toEqual({ view: caching.inside!.length - 1, step: caching.inside![caching.inside!.length - 1].steps.length - 1, playing: false })
  })
})

/**
 * Long walks through the app, moves picked by a seeded run of numbers: after every move the learner is somewhere
 * that exists. A failure names its seed and the moves that led to it, so it can be walked again.
 */
describe('walking at random across steps and topics', () => {
  const topics = ['caching', 'dns', 'load-balancer', 'client-server', 'consensus-raft', 'cdn']
  const all = everyRoute()

  /** Everything a screen reads to draw where the learner is. All of it must exist. */
  function check(say: () => string) {
    const s = app()
    const lesson = lessons.find((l) => l.meta.id === s.lessonId)
    if (!lesson) {
      expect(s.home, say()).toBe(true)
      return
    }
    const path = pathNow(s)
    expect(pathSteps(lesson), say()).toContain(path)
    expect(routeOf({ ...s, home: false }).path, say()).toBe(path)
    const walk = walkNow(s)
    const inside = insideNow(s)
    // What is in the store is in range by itself: reading it brought nothing back.
    expect(s.walks[playedNow(s)], say()).toBe(walk)
    expect(s.inside, say()).toBe(inside)
    // And so is every place the topic keeps, not only the one that plays: a screen that reads one raw, under any
    // name, still finds an idea, an example, a step and a view that exist.
    for (const [played, step] of [['learn', 'idea'], ['watch', 'learn'], ['real', 'real']] as const) {
      const list = stageLesson(lesson, step).walkthroughs
      const raw = s.walks[played]
      expect(fitWalk(raw, list), `${played}: ${say()}`).toBe(raw)
      expect(list[raw.example]?.steps[raw.step], `${played}: ${say()}`).toBeDefined()
    }
    expect(fitInside(s.inside, lesson.inside ?? []), say()).toBe(s.inside)
    const playing = path === 'learn' || path === 'watch' || path === 'real'
    const walkthrough = walkthroughNow(s)
    expect(Boolean(walkthrough), say()).toBe(playing)
    if (walkthrough) {
      expect(stageLesson(lesson, s.step).walkthroughs[walk.example], say()).toBe(walkthrough)
      const step = walkthrough.steps[walk.step]
      expect(step, say()).toBeDefined()
      expect(walk.sent, say()).toBeLessThanOrEqual(step.packets?.length ?? 0)
      if (walk.moving) expect(step.packets?.[walk.sent], say()).toBeDefined()
      if (path === 'learn') expect(ideasOf(lesson)[walk.example], say()).toBeDefined()
      if (path === 'watch') expect(lesson.walkthroughs[walk.example], say()).toBeDefined()
    }
    expect(lesson.inside![inside.view].steps[inside.step], say()).toBeDefined()
    // Only what is on the stage can be playing, and nothing plays under the home page or the landing page.
    const shown = !s.home && !s.landing
    for (const played of ['learn', 'watch', 'real'] as const) {
      if (!(shown && playing && played === playedNow(s))) expect(s.walks[played].playing || s.walks[played].moving, `${played}: ${say()}`).toBe(false)
    }
    if (!(shown && path === 'inside')) expect(s.inside.playing, say()).toBe(false)
    // The address says where this is, and going to that address is where the learner already is.
    const here = addressOf(s)
    if (here !== WELCOME) {
      expect(formatRoute(parseRoute(here)), say()).toBe(here)
      if (!s.home) {
        s.navigate(parseRoute(here))
        expect(app().walks, `going to ${here}: ${say()}`).toBe(s.walks)
        expect(app().inside, `going to ${here}: ${say()}`).toBe(s.inside)
        expect(addressOf(app()), say()).toBe(here)
      }
    }
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i: every place on the way exists', (seed) => {
    const r = seeded(seed)
    const n = () => r.below(16) - 3
    const junk: Route[] = [{ lessonId: 'no-such-topic', path: 'try' }, { lessonId: 'dns', path: 'watch', example: 'no-such-example', step: 3 }, { lessonId: 'dns', path: 'inside', example: 'no-such-view' }, { lessonId: 'cdn', path: 'real', step: 99 }, { lessonId: 'cdn' }, { lessonId: 'caching', path: 'learn', example: 'no-such-idea' }]
    const moves: [weight: number, name: string, act: () => void][] = [
      [6, 'navigate in these topics', () => app().navigate(r.pick(routesOf(r.pick(topics))))],
      [2, 'navigate anywhere', () => app().navigate(r.pick(all))],
      [1, 'navigate to what does not exist', () => app().navigate(r.pick(junk))],
      [1, 'navigate, replacing', () => app().navigate(r.pick(all), { replace: true })],
      [12, 'goPath', () => app().goPath(r.pick(STEPS))],
      [10, 'walkNext', () => app().walkNext()],
      [8, 'walkArrived', () => app().walkArrived()],
      [4, 'walkBack', () => app().walkBack()],
      [3, 'walkGoto', () => app().walkGoto(n())],
      [2, 'walkReplay', () => app().walkReplay(n(), n())],
      [2, 'walkOverview', () => app().walkOverview()],
      [1, 'walkRestart', () => app().walkRestart()],
      [3, 'walkExample', () => app().walkExample(n())],
      [3, 'ideaGoto', () => app().ideaGoto(n())],
      [5, 'insideGoto', () => (r.next() < 0.5 ? app().insideGoto(n()) : app().insideGoto(n(), n()))],
      [1, 'setInsideCode', () => app().setInsideCode(r.next() < 0.5)],
      [2, 'setStep', () => app().setStep(r.next() < 0.5 ? 'build' : 'explore')],
      [1, 'setLevel', () => app().setLevel(r.pick(LEVELS))],
      [1, 'setStageView', () => app().setStageView(r.next() < 0.5 ? '3d' : 'sequence')],
      [2, 'home', () => app().navigate(r.pick([{}, { realm: 'real' as const }, { realm: 'canvas' as const }]))],
      [1, 'landing page', () => app().setLanding(true)],
      [1, 'enterWorld', () => app().enterWorld()],
    ]
    const total = moves.reduce((sum, [weight]) => sum + weight, 0)
    const done: string[] = []
    const been = { places: new Set<string>(), steps: new Set<string>(), topics: new Set<string>() }
    for (let i = 0; i < 2500; i++) {
      let pick = r.below(total)
      const move = moves.find(([weight]) => (pick -= weight) < 0)!
      done.push(move[1])
      const say = () => `seed ${seed}, move ${i + 1}: ${done.slice(-6).join(', ')} -> ${addressOf(app())}`
      // Every move is at most one write, so the address changes at most once: nothing in between is ever seen.
      let written = 0
      const seen = addressesSeen(() => (written = writes(move[2])))
      expect(written, say()).toBeLessThanOrEqual(1)
      expect(seen.length, say()).toBeLessThanOrEqual(1)
      check(say)
      been.places.add(addressOf(app()))
      if (!app().home && !app().landing) been.steps.add(pathNow(app())) && been.topics.add(app().lessonId!)
    }
    // The walk really went round: every step of a topic, many topics, hundreds of different places.
    expect([...been.steps].sort()).toEqual([...STEPS].sort())
    expect(been.topics.size).toBeGreaterThan(20)
    expect(been.places.size).toBeGreaterThan(400)
    app().setLevel('beginner')
  })
})
