import { create } from 'zustand'
import { getLesson } from '@runeazy/learn-content/lessons'
import { stopOf, type ContinueItem, type Resume, type Stop } from '../../lib/home'
import { tryList } from '../../lib/markdown'
import { statKey } from '@runeazy/learn-engine/lib/metrics'
import { watchKeysNow } from '../../lib/watchNow'
import { experimentNow, screenNow, useAppStore, type AppState } from '../../store/useAppStore'
import { openSandbox } from '../practise/actions'
import { usePractise } from '../practise/state'
import { nextExperiment } from '../practise/useTry'

/**
 * Where the visitor was in the loop of an experiment, remembered between visits, so home's Continue can say
 * "Experiment 2 of 5 · Watch" after a reload (the store keeps guesses and the settle only while a topic is open).
 * Written by watching the store while Try it is on screen; at most every few seconds unless the stop changes.
 */
const KEY = 'learn-runeazy:resume:v1'
const STOPS: Stop[] = ['See', 'Predict', 'Do', 'Watch', 'Why']

export function loadResume(): Resume | undefined {
  try {
    const r = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Resume> | null
    if (!r || typeof r.topic !== 'string' || !Number.isInteger(r.experiment) || !STOPS.includes(r.stop as Stop)) return undefined
    const at = Number(r.at) || 0
    const readings = Array.isArray(r.readings) ? r.readings.filter((x): x is string => typeof x === 'string').slice(0, 2) : undefined
    return { topic: r.topic, experiment: r.experiment!, stop: r.stop as Stop, at, since: Number(r.since) || at, ...(r.sandbox ? { sandbox: true } : {}), ...(readings?.length ? { readings } : {}) }
  } catch {
    return undefined
  }
}

function saveResume(r: Resume) {
  try {
    localStorage.setItem(KEY, JSON.stringify(r))
  } catch {
    /* no storage: Continue starts the experiment at See */
  }
}

/** The resume record as a small store, so the home page re-renders when it changes. */
export const useResume = create<{ resume: Resume | undefined }>(() => ({ resume: loadResume() }))

/**
 * Where in the loop the experiment on screen is, or undefined off Try it. A finished experiment kept on screen at
 * its Why (the latch) resumes at the one its Next goes to, so Continue picks up where the learner was heading, not
 * at the first experiment left open earlier.
 */
export function stopNow(s: AppState, latch: { lesson: string; index: number } | null): { topic: string; experiment: number; stop: Stop; sandbox?: boolean } | undefined {
  if (screenNow(s) !== 'try') return undefined
  const lesson = getLesson(s.lessonId)
  if (!lesson) return undefined
  // The Sandbox is a place too: Continue opens it again ("Caching: the Sandbox").
  if (s.experiment.sandbox) return { topic: lesson.meta.id, experiment: -1, stop: 'Do', sandbox: true }
  const done = s.progress[lesson.meta.id]?.experiments ?? []
  const latched = latch && latch.lesson === lesson.meta.id ? latch.index : undefined
  const i = latched !== undefined ? nextExperiment(tryList(lesson.content).length, latched, done) : experimentNow(s)
  if (i < 0) return undefined
  const guessNeeded = Boolean(lesson.guesses?.[i])
  const guessed = s.guesses[`${lesson.meta.id}:${i}`] !== undefined || s.experiment.skipped.includes(i)
  const held = s.experiment.at === i ? s.experiment.held : 0
  return { topic: lesson.meta.id, experiment: i, stop: stopOf({ guessNeeded, guessed, held, done: false }) }
}

/** The values the stage shows now for the numbers keyed A and B (empty strings when one is not on the stage yet). */
export function readingsNow(s: AppState): string[] {
  const keys = watchKeysNow(s)
  const out = [keys.A, keys.B].filter((k): k is string => Boolean(k)).map((k) => String(s.stats.find((x) => statKey(x) === k)?.value ?? ''))
  return out.every((v) => v) ? out : []
}

let watching = false
/** Start remembering (once): called by the home screen module when it loads. */
export function watchResume() {
  if (watching || typeof window === 'undefined') return
  watching = true
  let lastKey = ''
  let lastWrite = 0
  let since = 0
  let sinceTopic = ''
  const look = () => {
    const s = useAppStore.getState()
    const now = stopNow(s, usePractise.getState().latch)
    if (!now) return
    const t = Date.now()
    if (now.topic !== sinceTopic) {
      const kept = useResume.getState().resume
      since = kept?.topic === now.topic && t - kept.at < 30 * 60_000 ? kept.since : t
      sinceTopic = now.topic
    }
    const key = `${now.topic}:${now.experiment}:${now.stop}:${now.sandbox ? 'sandbox' : ''}`
    if (key === lastKey && t - lastWrite < 5_000) return
    lastKey = key
    lastWrite = t
    const readings = readingsNow(s)
    const resume: Resume = { ...now, at: t, since, ...(readings.length ? { readings } : {}) }
    saveResume(resume)
    useResume.setState({ resume })
  }
  useAppStore.subscribe(look)
  usePractise.subscribe(look)
}

/** Continue: the place, and the Sandbox when that is where the learner was. */
export function goContinue(cont: ContinueItem) {
  useAppStore.getState().navigate(cont.route)
  if (cont.sandbox) openSandbox()
}
