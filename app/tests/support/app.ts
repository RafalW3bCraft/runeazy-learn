import { vi } from 'vitest'
import { lessons } from '@runeazy/learn-content/lessons'
import type { AddressBar } from '../../src/lib/address'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { addressOf, type Route } from '../../src/lib/route'
import { useAppStore } from '../../src/store/useAppStore'
import { useHomeView } from '../../src/lib/homePlace'

/**
 * What the tests of the store share. The store is the real one (it loads without a window); the browser's
 * address bar, its history and its storage are small stand-ins, so the real code of lib/address.ts runs here.
 */
export const store = useAppStore
const initial = store.getState()

/** The store as a new visit finds it: the home page, no topic open. */
export const reset = () => {
  store.setState(initial, true)
  useHomeView.setState({ view: { view: 'topics' } })
}

/** What the address bar would say now. */
export const address = () => addressOf(store.getState())

/** How many times the store is written while something is done. */
export function writes(act: () => void): number {
  let n = 0
  const stop = store.subscribe(() => n++)
  act()
  stop()
  return n
}

/** Every address the store passes through while something is done, each time it changes. */
export function addressesSeen(act: () => void): string[] {
  const seen: string[] = []
  let last = address()
  const stop = store.subscribe((s) => {
    const now = addressOf(s)
    if (now !== last) seen.push((last = now))
  })
  act()
  stop()
  return seen
}

/** Every place that has an address: the home page's sections, and in every topic each idea, example, step and look inside. */
export function everyRoute(): Route[] {
  const routes: Route[] = [
    { home: { view: 'topics' } },
    { home: { view: 'topics', subject: 'system-design' } },
    { home: { view: 'software', place: 'tools' } },
    { home: { view: 'software', place: 'tools', item: 'postgresql' } },
    { home: { view: 'software', place: 'internals', item: 'kubernetes' } },
    { home: { view: 'software', place: 'cloud' } },
    { home: { view: 'cases' } },
    { home: { view: 'explore' } },
    { realm: 'real' },
    { realm: 'canvas' },
  ]
  for (const lesson of lessons) routes.push(...routesOf(lesson.meta.id))
  return routes
}

/** The same for one topic. */
export function routesOf(lessonId: string): Route[] {
  const lesson = lessons.find((l) => l.meta.id === lessonId)!
  const routes: Route[] = []
  for (const idea of ideasOf(lesson)) routes.push({ lessonId, path: 'learn', example: idea.id })
  for (const w of lesson.walkthroughs) {
    routes.push({ lessonId, path: 'watch', example: w.id })
    w.steps.forEach((_, i) => routes.push({ lessonId, path: 'watch', example: w.id, step: i + 1 }))
  }
  routes.push({ lessonId, path: 'real' })
  lesson.real?.walk?.steps.forEach((_, i) => routes.push({ lessonId, path: 'real', step: i + 1 }))
  for (const v of lesson.inside ?? []) v.steps.forEach((_, i) => routes.push({ lessonId, path: 'inside', example: v.id, step: i + 1 }))
  routes.push({ lessonId, path: 'try' }, { lessonId, path: 'quiz' })
  return routes
}

/**
 * A browser's address bar and history: the entries, Back and Forward, and typing an address. Like a browser it
 * first moves and then says so (hashchange), and writing the history from the page says nothing.
 */
export function browserAt(hash: string) {
  const entries = [hash]
  let at = 0
  const listeners = new Set<() => void>()
  const say = () => [...listeners].forEach((listener) => listener())
  const bar: AddressBar = {
    location: {
      get hash() {
        return entries[at]
      },
    },
    history: {
      pushState(_data, _unused, url) {
        entries.splice(at + 1, entries.length, url)
        at++
      },
      replaceState(_data, _unused, url) {
        entries[at] = url
      },
    },
    addEventListener: (_type, listener) => void listeners.add(listener),
    removeEventListener: (_type, listener) => void listeners.delete(listener),
  }
  return {
    bar,
    /** Every entry of the history, oldest first. */
    entries,
    /** The address the browser is at. */
    get hash() {
      return entries[at]
    },
    /** Back (-1) or Forward (1). False when there is nowhere to go. */
    go(by: number) {
      if (at + by < 0 || at + by >= entries.length) return false
      at += by
      say()
      return true
    },
    /** Back or Forward, up to the moment before the browser says so. */
    move(by: number) {
      at = Math.max(0, Math.min(entries.length - 1, at + by))
    },
    say,
    /** Typing an address, or following a link to one: a new entry. */
    type(to: string) {
      entries.splice(at + 1, entries.length, to)
      at++
      say()
    },
  }
}

/** The browser's storage, counting how often it is read and written. Put back by `vi.unstubAllGlobals()`. */
export function storage(values: Record<string, string> = {}) {
  const count = { reads: 0, writes: 0 }
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (count.reads++, values[key] ?? null),
    setItem: (key: string, value: string) => {
      count.writes++
      values[key] = String(value)
    },
    removeItem: (key: string) => void delete values[key],
  })
  return { values, count, prefs: () => JSON.parse(values.layout ?? '{}') as { last?: string; entered?: boolean } }
}

/** A run of numbers that looks random and is the same every time (mulberry32), so a failing walk can be run again. */
export function seeded(seed: number) {
  let a = seed >>> 0
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { next, below: (n: number) => Math.floor(next() * n), pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] }
}
