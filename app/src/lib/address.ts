import { savePrefs } from './prefs'
import { isCheckoutPath } from './checkoutPath'
import type { Params, SimConfig } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { addressOf, homeFromQuery, isNewPlace, isWelcome, parseRoute, routeOf, samePlace } from './route'
import { useHomeView } from './homePlace'

/** The paths that are places in the app (everything else, like /models/… or a file, is left to the browser). */
const APP_PATH = /^\/(?:$|welcome$|learn(?:\/|$)|tools(?:\/|$)|internals(?:\/|$)|build-a-cloud(?:\/|$)|real-systems(?:\/|$)|explore$|design-canvas$)/
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { useAppStore } from '../store/useAppStore'

/** The parts of the browser the address needs. The tests pass their own, so this runs without a window. */
export interface AddressBar {
  /** The path (and query) of the page; `hash` still carries old `#/…` addresses until they are replaced. */
  location: { hash: string; pathname?: string; search?: string }
  history: {
    pushState(data: unknown, unused: string, url: string): void
    replaceState(data: unknown, unused: string, url: string): void
  }
  addEventListener(type: 'hashchange' | 'popstate', listener: () => void): void
  removeEventListener(type: 'hashchange' | 'popstate', listener: () => void): void
}

/** Bare site addresses open the Learn page. */
const isBare = (address: string) => address === '' || address === '/' || address === '#' || address === '#/'

/**
 * Keeps the address bar and the store in step, both ways: the address bar follows what is on screen, and going
 * to an address shows it. So a link to one step of one example can be shared, and the browser's Back and Forward
 * buttons move between the places visited.
 *
 * It is started once, before the first render (main.tsx), and the address the visit starts at is applied right
 * then: a link straight to a topic never draws the home page first.
 *
 * One move is one entry for the Back button. The store is written once for a move (`navigate`), and that one
 * change is either a new entry or, for a move that what plays made by itself, a new address for the entry that is
 * open (`isNewPlace` in lib/route.ts says which). Nothing here runs for the live system's updates, and the place to
 * continue from is saved only when the address has really changed. Returns the way to stop.
 */
export function followAddress(browser: AddressBar = window, search: string = typeof location === 'undefined' ? '' : location.search): () => void {
  const store = useAppStore
  // The address the browser is at: an old `#/…` address while one is in the bar, else the path.
  const here = () => {
    const hash = browser.location.hash
    if (hash && hash.startsWith('#/')) return hash
    return browser.location.pathname ?? (hash || '/')
  }
  // The address the app has gone to. When the address bar says something else, the browser has moved and is
  // about to say so (popstate): until then the address is the browser's, and is not to be written over.
  let known = here()
  const write = (how: 'pushState' | 'replaceState', address: string) => {
    browser.history[how](null, '', address)
    known = address
  }
  // "Continue" on the home page: the last place in a topic. Only a topic's address is ever kept (never the home
  // page's or the landing page's), and it is written only when it is not the one written last.
  let kept = store.getState().lastVisit
  const keep = () => {
    const s = store.getState()
    if (s.landing || !routeOf(s).lessonId) return
    const address = addressOf(s)
    if (address === kept) return
    kept = address
    savePrefs({ last: address })
  }

  // The browser is at an address (the one the visit starts at, or one that Back, Forward, a link or typing led
  // to): show it. The address bar is left alone while that is done, and is then corrected if what is on screen
  // is not what was asked for (a topic that does not exist, an address cut short).
  let showing = false
  const show = (first = false) => {
    known = here()
    showing = true
    const requested = known
    let navigation: void | Promise<void>
    try {
      let route = parseRoute(known)
      // An old link to a part of home (`?view=tools`, `?subject=linux`): read once, then replaced by its path.
      if (first && search && !route.lessonId && !route.realm && !route.home) route = { home: homeFromQuery(search) }
      if (isWelcome(known) || (isBare(known) && !search)) {
        useHomeView.getState().set({ view: 'topics' })
        navigation = store.getState().navigate({})
      }
      else {
        if (route.home) useHomeView.getState().set(route.home)
        const { home: _home, ...move } = route
        navigation = store.getState().navigate(move)
      }
    } finally {
      showing = false
    }
    const finish = () => {
      const state = store.getState()
      if (here() !== requested || state.loadingLesson || state.lessonLoadError) return
      // Query controls are applied after the complete scene has loaded, including on a direct deep link.
      if (first && search) {
        const set = paramsFromQuery(search, getLesson(state.lessonId)?.scene.sim)
        if (Object.keys(set).length) state.applySetup([{ set }], state.playing)
      }
      const address = addressOf(store.getState())
      if (address !== known) write('replaceState', address)
      keep()
    }
    if (navigation) void navigation.then(finish)
    else finish()
  }
  show(true)

  const stop = store.subscribe((s, before) => {
    // Only a change of place is looked at: the live system writes to the store several times a second.
    if (showing || s.loadingLesson || s.lessonLoadError || samePlace(s, before) || (s.landing && before.landing)) return
    if (here() !== known) return
    const address = addressOf(s)
    if (address !== known) write(isNewPlace(before, s) ? 'pushState' : 'replaceState', address)
    keep()
  })
  // A move between parts of home (Learn, a subject, Tools, a product) changes the address too: one entry each.
  const stopHome = useHomeView.subscribe(() => {
    const s = store.getState()
    if (showing || s.landing || (getLesson(s.lessonId) && !s.home)) return
    if (here() !== known) return
    const address = addressOf(s)
    if (address !== known) write('pushState', address)
  })
  const onMove = () => show()
  browser.addEventListener('popstate', onMove)
  browser.addEventListener('hashchange', onMove)
  // A click on a link to a place in the app moves within the app: no reload, one entry for Back.
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const a = (e.target as Element | null)?.closest?.('a')
    if (!a || a.target || a.hasAttribute('download')) return
    const url = new URL(a.href, location.href)
    if (url.origin !== location.origin || isCheckoutPath(url.pathname)) return
    const to = url.hash.startsWith('#/') ? url.hash : url.pathname + url.search
    if (!url.hash.startsWith('#/') && !APP_PATH.test(url.pathname)) return
    e.preventDefault()
    browser.history.pushState(null, '', to)
    show()
  }
  const inBrowser = typeof document !== 'undefined' && (browser as unknown) === (typeof window === 'undefined' ? undefined : window)
  if (inBrowser) document.addEventListener('click', onClick)
  return () => {
    browser.removeEventListener('popstate', onMove)
    browser.removeEventListener('hashchange', onMove)
    if (inBrowser) document.removeEventListener('click', onClick)
    stopHome()
    stop()
  }
}

/**
 * The controls of a topic named in a query string (`?cacheSize=40&rps=10`): only keys that are controls of its
 * scene.json, numbers clamped to the control's range and snapped to its step, switches as on or off, choices only
 * among its options. Anything else is left out.
 */
export function paramsFromQuery(search: string, sim: SimConfig | undefined): Params {
  const query = new URLSearchParams(search)
  const out: Params = {}
  for (const c of sim?.controls ?? []) {
    const raw = query.get(c.key)
    if (raw === null) continue
    if (c.type === 'slider') {
      const n = Number(raw)
      if (!Number.isFinite(n)) continue
      const stepped = c.step > 0 ? c.min + Math.round((n - c.min) / c.step) * c.step : n
      out[c.key] = Math.min(c.max, Math.max(c.min, Number(stepped.toFixed(6))))
    } else if (c.type === 'toggle') {
      if (/^(1|true|on)$/i.test(raw)) out[c.key] = true
      else if (/^(0|false|off)$/i.test(raw)) out[c.key] = false
    } else if (c.options.some(([v]) => v === raw)) out[c.key] = raw
  }
  return out
}

/**
 * The address of the live system's state, for the Workbench address line: the controls that differ from their
 * defaults, in the order of the scene's controls (`?cacheSize=40&rps=10`), or '' when all are as they start.
 */
export function stateQuery(params: Params, sim: SimConfig | undefined): string {
  const defaults = controlDefaults(sim)
  const parts: string[] = []
  for (const c of sim?.controls ?? []) {
    const v = params[c.key]
    if (v === undefined || v === defaults[c.key]) continue
    parts.push(`${encodeURIComponent(c.key)}=${encodeURIComponent(typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v))}`)
  }
  return parts.length ? `?${parts.join('&')}` : ''
}
