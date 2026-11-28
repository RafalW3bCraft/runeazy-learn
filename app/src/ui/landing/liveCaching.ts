import { lastAddress } from '../../lib/route'
import { useEffect, useLayoutEffect } from 'react'
import { create } from 'zustand'
import { controlDefaults } from '@runeazy/learn-engine/sceneData'
import { getLesson } from '@runeazy/learn-content/lessons'
import { statNumber } from '@runeazy/learn-engine/lib/metrics'
import { WALK_START } from '@runeazy/learn-engine/lib/walkthrough'
import { useAppStore, type AppState } from '../../store/useAppStore'

/** The topic the landing page runs live, and the experiment its practice band shows (experiment 2: Cache size to 40). */
export const LIVE = 'caching'
export const EXPERIMENT = 1
/** The two numbers the experiment watches, A and B, and the parts they sit on. */
export const WATCH = [
  { key: 'A', node: 'cache', label: 'Cache hit rate' },
  { key: 'B', node: 'db', label: 'Database reads / s' },
] as const
/** How long the system runs before the landing makes the experiment's move by itself. */
const MOVE_AFTER = 7000
/**
 * The landing's system warms up fast: it runs at WARM_SPEED until WARM_UNTIL seconds of its own time, about four
 * seconds on the page, so a first visitor never sees a cold system whose numbers disagree (Users 3.3/s and Cache
 * hit rate 20% beside Database reads 0). With reduced motion it starts at normal speed.
 */
export const WARM_SPEED = 6
export const WARM_UNTIL = 24

/** The move the landing makes, and what A and B read just before it ("was"). */
interface Move {
  key: string
  from: number
  to: number
  /** When it was made (Date.now()), and A and B at that moment. */
  at: number | null
  was: Record<string, number | undefined>
}
export const useLandingMove = create<Move>(() => ({ key: 'cacheSize', from: 15, to: 40, at: null, was: {} }))

/** A watched number now, read off the live system. */
export function watchNow(s: AppState, node: string, label: string): number | undefined {
  const stat = s.stats.find((x) => x.node === node && x.label === label)
  return stat ? statNumber(stat) : undefined
}

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Runs Caching live under the landing page (07). The store holds one live system; under the landing page there is
 * usually none (a first visit), or the visitor's own topic, paused. When it is not Caching, Caching is set up fresh,
 * as a topic is when it opens, and what was there is put back when the landing page goes, unless the visitor went
 * into a topic (then that topic is what is open). After a few seconds the landing makes experiment 2's move by
 * itself (Cache size 15 to 40), so the numbers on the parts and in the band move as the drawing says.
 *
 * Needs from integrator: an action that runs a topic's live system under the landing page; until then this writes
 * the store's topic fields itself (one write in, one write back), in the shape freshTopic gives them.
 */
export function useLiveCaching(topic = LIVE) {
  useLayoutEffect(() => {
    const store = useAppStore
    const before = store.getState()
    const lesson = getLesson(topic)
    if (!lesson) return
    const seeded = before.lessonId !== topic
    const defaults = controlDefaults(lesson.scene.sim)
    const seed: Partial<AppState> = {
      previewAddress: before.previewAddress ?? lastAddress(before),
      lessonId: topic,
      home: before.home,
      mode: 'playground',
      step: 'explore',
      tryStep: 'explore',
      walks: { learn: WALK_START, watch: WALK_START, real: WALK_START },
      inside: { view: 0, step: 0, playing: false },
      selectedNodeId: null,
      playing: true,
      params: topic === LIVE ? { ...defaults, cacheSize: reduced() ? 40 : defaults.cacheSize } : defaults,
      failedNodes: [],
      activeMission: null,
      simEpoch: before.simEpoch + 1,
      stats: [],
      history: {},
      historyAt: -1,
      simTime: 0,
      loads: {},
      cut: [],
      events: [],
      autoFocus: true,
      stageView: '3d',
      speed: reduced() ? 1 : WARM_SPEED,
    }
    const kept = Object.fromEntries(Object.keys(seed).map((k) => [k, before[k as keyof AppState]])) as Partial<AppState>
    store.setState(seeded ? seed : { playing: true })
    // Back to normal speed once warm (or at once when the visitor leaves for a topic).
    const warm = seeded && !reduced()
    const off = warm
      ? store.subscribe((s) => {
          if (s.lessonId !== topic || s.simTime >= WARM_UNTIL) {
            off?.()
            if (s.speed === WARM_SPEED) store.setState({ speed: 1 })
          }
        })
      : undefined
    useLandingMove.setState({ from: Number(seeded ? defaults.cacheSize : before.params.cacheSize), at: null, was: {} })
    return () => {
      off?.()
      if (store.getState().speed === WARM_SPEED) store.setState({ speed: 1 })
      const s = store.getState()
      // Still Caching under the home page or the canvas (not a topic the visitor opened): put back what was there.
      if (seeded && s.lessonId === topic && (s.home || s.landing)) store.setState(kept)
    }
  }, [topic])

  // The experiment's move, made once by the landing itself (not with reduced motion: the system starts at 40 then).
  useEffect(() => {
    if (topic !== LIVE || reduced()) return
    const timer = setTimeout(() => {
      const s = useAppStore.getState()
      if (s.lessonId !== topic || s.params.cacheSize === 40) return
      const was = Object.fromEntries(WATCH.map((w) => [w.key, watchNow(s, w.node, w.label)]))
      useLandingMove.setState({ at: Date.now(), was })
      s.setParam('cacheSize', 40)
    }, MOVE_AFTER)
    return () => clearTimeout(timer)
  }, [topic])
}
