import { getLesson } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import type { PathStep } from './path'
import { useHomeView, type HomeView, type Place } from './homePlace'
import { PRODUCT_IDS } from './products'
import { insideNow, pathNow, useAppStore, walkNow, type AppState, type NavigateOptions, type Realm } from '../store/useAppStore'

/**
 * Where the visitor is, as an address: a clean path that follows the bar (2026-11-18). One canonical path per page,
 * lower case with hyphens, the page's identity in the path and never in a query.
 *
 *   /learn                                      Learn: the ideas
 *   /learn/system-design                        one subject's map
 *   /learn/topic/caching                        a topic's Idea list
 *   /learn/topic/caching/ideas/lru-eviction     one idea
 *   /learn/topic/dns/examples/nameserver-down/4 a step of an example
 *   /learn/topic/caching/inside/redis-eviction/2  a step of a look inside a part
 *   /learn/topic/caching/try                    the live system   (…/quiz, …/real, …/real/3)
 *   /tools  /tools/postgresql                   Tools, and one product there
 *   /internals/postgresql  /build-a-cloud/postgresql
 *   /real-systems  /real-systems/cases  /explore  /design-canvas
 *
 * The landing page is /welcome (WELCOME below). Old addresses (`#/caching/learn`, `?view=tools`) are still read, and
 * lib/address.ts replaces them with the path. Going to an address is the store's `navigate`; keeping the address bar
 * in step with the store is lib/address.ts.
 */
export interface Route {
  /** With no topic: what the home page shows, where it is not the world of topics. */
  realm?: 'real' | 'canvas'
  lessonId?: string
  path?: PathStep
  list?: true
  practice?: PracticeRoute
  /** Watch: the example's id. Inside: the view's id. */
  example?: string
  /** A step of the example, counted from 1. */
  step?: number
  /** With no topic: which part of home (Learn, a subject, Tools, Internals, Build a cloud, the cases, Explore). */
  home?: HomeView
}

export type PracticeRoute =
  | { kind: 'experiment'; index: number }
  | { kind: 'challenge'; id: string }
  | { kind: 'sandbox' | 'lab' }

const LIST_SEGMENT = 'list'
const PATHS: PathStep[] = ['watch', 'learn', 'inside', 'try', 'quiz', 'real']

/** A topic's steps as they are written in a path. */
const STEP_SEGMENT: Record<PathStep, string> = { learn: 'ideas', watch: 'examples', inside: 'inside', try: 'try', quiz: 'quiz', real: 'real' }
const SEGMENT_STEP = Object.fromEntries(Object.entries(STEP_SEGMENT).map(([k, v]) => [v, k])) as Record<string, PathStep>

/** The software places as they are written in a path. */
const PLACE_SEGMENT: Record<Place, string> = { tools: 'tools', internals: 'internals', cloud: 'build-a-cloud' }
const SEGMENT_PLACE = Object.fromEntries(Object.entries(PLACE_SEGMENT).map(([k, v]) => [v, k])) as Record<string, Place>

/** A part of an address as it was written. One that cannot be read (a broken %-code) is taken as it stands: it names nothing. */
const decode = (part: string) => {
  try {
    return decodeURIComponent(part)
  } catch {
    return part
  }
}

/** An address of the old kind, `#/caching/learn/lru-eviction`: still read, so links already shared keep working. */
function parseOld(hash: string): Route {
  const [lessonId, path, a, b] = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decode)
  if (!lessonId) return {}
  if ((lessonId === 'real' || lessonId === 'canvas') && !path) return { realm: lessonId }
  if (!path) return { lessonId, path: 'learn', list: true }
  const route: Route = { lessonId, path: PATHS.includes(path as PathStep) ? (path as PathStep) : 'watch' }
  if ((route.path === 'watch' || route.path === 'inside' || route.path === 'learn') && a) {
    route.example = a
    if (/^\d+$/.test(b ?? '')) route.step = Number(b)
  } else if (route.path === 'real' && /^\d+$/.test(a ?? '')) {
    route.step = Number(a)
  }
  return route
}

/** The old way home's parts were addressed, in the query (`?view=tools`, `?subject=linux`): still read. */
export function homeFromQuery(search: string): HomeView | undefined {
  const q = new URLSearchParams(search)
  const v = q.get('view')
  const item = q.get('item') ?? undefined
  const subject = q.get('subject') ?? undefined
  if (v === 'screen' || v === 'explore') return { view: 'explore' }
  if (v === 'real-systems') return { view: 'cases' }
  if (v === 'open-source' || v === 'software') return { view: 'software', place: 'tools', item }
  if (v && SEGMENT_PLACE[v]) return { view: 'software', place: SEGMENT_PLACE[v], item }
  if (subject) return PRODUCT_IDS.has(subject) ? { view: 'software', place: 'tools', item: subject } : { view: 'topics', subject }
  return undefined
}

/** Read an address: a path, or an old `#/…` address. */
export function parseRoute(address: string): Route {
  if (address.startsWith('#')) return parseOld(address)
  const [path, query = ''] = address.split('?')
  const [a, b, c, d, e, f] = path.split('/').filter(Boolean).map(decode)
  if (!a) {
    const home = query ? homeFromQuery(query) : undefined
    return home ? { home } : {}
  }
  if (a === 'learn') {
    if (!b) return { home: { view: 'topics' } }
    if (b !== 'topic') return PRODUCT_IDS.has(b) ? { home: { view: 'software', place: 'tools', item: b } } : { home: { view: 'topics', subject: b } }
    if (!c) return { home: { view: 'topics' } }
    if (!d) return { lessonId: c, path: 'learn', list: true }
    const route: Route = { lessonId: c, path: SEGMENT_STEP[d] ?? 'watch' }
    if (e === LIST_SEGMENT && SEGMENT_STEP[d] && route.path !== 'quiz') return { ...route, list: true }
    if ((route.path === 'watch' || route.path === 'inside' || route.path === 'learn') && e) {
      route.example = e
      if (/^\d+$/.test(f ?? '')) route.step = Number(f)
    } else if (route.path === 'real' && /^\d+$/.test(e ?? '')) route.step = Number(e)
    if (route.path === 'try') {
      if (e === 'experiment' && /^[1-9][0-9]*$/.test(f ?? '')) route.practice = { kind: 'experiment', index: Number(f) - 1 }
      else if (e === 'challenge' && f) route.practice = { kind: 'challenge', id: f }
      else if (e === 'sandbox' || e === 'lab') route.practice = { kind: e }
    }
    return route
  }
  if (SEGMENT_PLACE[a]) return { home: { view: 'software', place: SEGMENT_PLACE[a], item: b } }
  if (a === 'real-systems') return b === 'cases' ? { home: { view: 'cases' } } : { realm: 'real' }
  if (a === 'explore') return { home: { view: 'explore' } }
  if (a === 'design-canvas') return { realm: 'canvas' }
  return {}
}

/** The path of a part of home. */
export function homePath(view: HomeView): string {
  if (view.view === 'software') return `/${PLACE_SEGMENT[view.place]}${view.item ? `/${encodeURIComponent(view.item)}` : ''}`
  if (view.view === 'cases') return '/real-systems/cases'
  if (view.view === 'explore') return '/explore'
  if (view.view === 'shelf') return '/tools'
  return view.view === 'topics' && view.subject ? `/learn/${encodeURIComponent(view.subject)}` : '/learn'
}

/** The path of a topic as a whole: its home page. */
export const topicPath = (id: string) => `/learn/topic/${encodeURIComponent(id)}`

export function formatRoute(route: Route): string {
  if (!route.lessonId) return route.realm === 'real' ? '/real-systems' : route.realm === 'canvas' ? '/design-canvas' : homePath(route.home ?? { view: 'topics' })
  const path = route.path ?? 'watch'
  const parts = [STEP_SEGMENT[path]]
  if (route.list && path !== 'quiz') parts.push(LIST_SEGMENT)
  else if (path === 'try' && route.practice) {
    const p = route.practice
    parts.push(p.kind)
    if (p.kind === 'experiment') parts.push(String(p.index + 1))
    if (p.kind === 'challenge') parts.push(p.id)
  }
  const named = (path === 'watch' || path === 'inside' || path === 'learn') && route.example
  if (!route.list && named) parts.push(route.example!)
  if (!route.list && route.step && (path === 'real' || named)) parts.push(String(route.step))
  return `${topicPath(route.lessonId)}/${parts.map(encodeURIComponent).join('/')}`
}

type State = AppState

/** The address of what is on screen now (of the place under the landing page, while that is showing). */
export function routeOf(s: State): Route {
  const lesson = getLesson(s.lessonId)
  if (s.home || !lesson) return homeRoute(s.realm)
  const path = pathNow(s)
  const route: Route = { lessonId: lesson.meta.id, path }
  if (s.outline) return { ...route, list: true }
  if (path === 'try') {
    if (s.step === 'build') route.practice = { kind: 'lab' }
    else if (s.practice) route.practice = s.practice
    return route
  }
  const walk = walkNow(s)
  if (path === 'watch') route.example = lesson.walkthroughs[walk.example]?.id
  if (path === 'learn' && s.step === 'idea') route.example = ideasOf(lesson)[walk.example]?.id
  if (path === 'inside') {
    const at = insideNow(s)
    route.example = lesson.inside?.[at.view]?.id
    route.step = at.step + 1
  }
  if ((path === 'watch' || path === 'real') && s.mode === 'walkthrough' && !walk.overview) route.step = walk.step + 1
  return route
}

/** The home page showing one of its sections, as an address: a realm, or the part of home open now. */
export const homeRoute = (realm: Realm): Route => (realm === 'design' || !realm ? { home: useHomeView.getState().view } : { realm })

/** The landing page's address. Every other address is a place in the world. */
export const WELCOME = '/welcome'

/** Whether an address is the landing page's, new or old. */
export const isWelcome = (address: string) => address === WELCOME || address === '#/welcome'

/** What the address bar says for what is on screen now. */
export const addressOf = (s: State): string => s.landing ? WELCOME : formatRoute(routeOf(s))

/**
 * Whether two states are the same place: nothing the address is worked out from differs. The live system writes
 * to the store several times a second, and whoever follows the address must not look further on those writes.
 * (routeOf and addressOf read these fields and no others: tests/store-navigation.test.ts holds them to it.)
 */
export const PLACE_FIELDS = ['landing', 'home', 'realm', 'lessonId', 'mode', 'step', 'walks', 'inside', 'outline', 'practice'] as const
export const samePlace = (a: State, b: State): boolean => PLACE_FIELDS.every((field) => a[field] === b[field])

/**
 * Whether a move is a new place for the Back button. Every move the visitor makes that changes the address is one:
 * another topic, step, example, idea or look inside, and a step within an example, the real system or a look
 * inside. A move that asked to be quiet only changes the address of the entry that is open: what plays moving on
 * by itself (the next idea, the next step of an example or of a look inside), or a `navigate` told to `replace`.
 */
export const isNewPlace = (before: State, s: State): boolean => s.quiet === before.quiet && addressOf(before) !== addressOf(s)

/**
 * Where "Continue" on the home page leads, as an address: the topic that is still open under the home page, at
 * the place it was left, or else the place in a topic where the last visit ended ('' when there is none).
 */
export const lastAddress = (s: State): string => s.previewAddress ?? (getLesson(s.lessonId) ? formatRoute(routeOf({ ...s, home: false })) : s.lastVisit)

/** Go to an address, from anywhere in the code: the store's `navigate`. */
export const openRoute = (route: Route, options?: NavigateOptions) => useAppStore.getState().navigate(route, options)

/**
 * Open a place: a topic on its ideas, or with `real` its real system, on the topic's Real world step. What a click
 * on the map, Start on the home page, the landing page's topics and "More from this company" do: one move.
 */
export const openPlace = (id: string, real = false) => openRoute({ lessonId: id, path: real ? 'real' : 'learn' })
