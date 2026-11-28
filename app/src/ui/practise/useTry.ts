import { useEffect, useRef } from 'react'
import type { Experiment, Guess, Lesson, SimControl, SolveStep } from '@runeazy/learn-engine/types'
import { getLesson } from '@runeazy/learn-content/lessons'
import { getLab } from '@runeazy/learn-content/lessons/labs'
import { loopPhase, taskControl, taskFails, type Phase } from '@runeazy/learn-engine/lib/loop'
import { tryList } from '../../lib/markdown'
import { experimentWait } from '../../lib/progress'
import { experimentNow, sandboxNow, useAppStore } from '../../store/useAppStore'
import { usePractise } from './state'

const NONE: number[] = []
const NO_MISSIONS: string[] = []

/** What the Try it screen shows: an experiment's loop, the Sandbox, a topic's challenges, or its code lab. */
export type TryMode = 'experiment' | 'sandbox' | 'challenges' | 'lab'

/** Everything the Try it screen needs to know about the experiment on screen, worked out once (lib/loop.ts). */
export interface TryNow {
  lesson: Lesson
  mode: TryMode
  /** How many experiments the topic has. */
  count: number
  challenge: string | null
  /** The experiment on screen, counted from 0; -1 when none. */
  index: number
  experiment?: Experiment
  guess?: Guess | null
  /** The option picked for its guess. */
  picked?: number
  skipped: boolean
  /** The experiment on screen is done. */
  done: boolean
  doneList: number[]
  phase: Phase
  resultReady: boolean
  setup?: SolveStep[] | null
  /** The control the task names (ringed, locked before the guess). */
  control?: SimControl
  /** The parts the task takes down. */
  fails: string[]
  wait: number
  held: number
  /** `lesson:index`, the key of guesses and of the screen's own notes. */
  key: string
  /** The task's control and Fail buttons are locked: a guess is still to be made. */
  locked: boolean
}

/** The experiment on screen and its loop. Undefined when no topic is open. */
export function useTry(): TryNow | undefined {
  const lessonId = useAppStore((s) => s.lessonId)
  const lesson = getLesson(lessonId)
  const sandbox = useAppStore(sandboxNow)
  const current = useAppStore(experimentNow)
  const selection = useAppStore(s => s.practice)
  const build = useAppStore((s) => s.step === 'build')
  const latch = usePractise((s) => s.latch)
  const doneList = useAppStore((s) => (lessonId ? (s.progress[lessonId]?.experiments ?? NONE) : NONE))
  const latched = latch && latch.lesson === lessonId ? latch.index : undefined
  const index = !lesson || sandbox ? -1 : selection?.kind === 'experiment' ? selection.index : latched ?? current
  const key = `${lessonId}:${index}`
  // The guess of this visit, or for an experiment done before (a reload), the one saved with it in progress v3.
  const picked = useAppStore((s) => s.guesses[key] ?? (lessonId && index >= 0 ? s.progress[lessonId]?.predictions[index] : undefined))
  const skipped = useAppStore((s) => s.experiment.skipped.includes(index))
  const params = useAppStore((s) => s.params)
  const failed = useAppStore((s) => s.failedNodes)
  const held = useAppStore((s) => (index >= 0 && s.experiment.at === index ? s.experiment.held : 0))
  const moved = useAppStore((s) => s.experiment.moved.includes(index))
  const asked = usePractise((s) => s.early.includes(key))
  if (!lesson) return undefined
  const challenges = lesson.missions.length > 0
  const count = challenges ? lesson.missions.length : tryList(lesson.content).length
  const mode: TryMode = build && getLab(lesson.meta.id) ? 'lab' : sandbox ? 'sandbox' : challenges ? 'challenges' : index < 0 ? 'sandbox' : 'experiment'
  const experiment = index >= 0 ? lesson.experiments?.[index] : undefined
  const guess = index >= 0 ? lesson.guesses?.[index] : undefined
  const setup = index >= 0 ? lesson.tries?.[index] : undefined
  const wait = index >= 0 ? experimentWait(lesson, index) : 0
  const done = doneList.includes(index)
  const result = loopPhase({ guess, picked, skipped, done, setup, moved, params, failed, held, wait })
  const resultReady = result === 'why'
  const phase = resultReady && !asked ? 'watch' : result
  const controls = lesson.scene.sim?.controls ?? []
  return {
    lesson,
    mode,
    count,
    challenge: selection?.kind === 'challenge' ? selection.id : null,
    index,
    experiment,
    guess,
    picked,
    skipped,
    done,
    doneList,
    phase,
    resultReady,
    setup,
    control: taskControl(experiment, controls, setup),
    fails: taskFails(setup),
    wait,
    held,
    key,
    locked: mode === 'experiment' && phase === 'predict',
  }
}

/**
 * Keep an experiment on screen once it ticks itself: the store moves on to the next one at once, but the learner has
 * not read its Why yet. Next ("Experiment 3 of 5") lets go of it. Called by the margin (and the phone's words).
 */
export function useLatch() {
  const lessonId = useAppStore((s) => s.lessonId)
  const current = useAppStore(experimentNow)
  const missions = useAppStore((s) => (getLesson(s.lessonId)?.missions.length ? NO_MISSIONS : undefined))
  const sandbox = useAppStore(sandboxNow)
  const selected = useAppStore(s => s.practice?.kind === 'experiment')
  const was = useRef({ lessonId, current })
  // The Sandbox opened (from its pip, the outline's door or the address): nothing is kept on screen over it.
  useEffect(() => {
    if (!sandbox) return
    usePractise.getState().setLatch(null)
  }, [sandbox])
  useEffect(() => {
    const before = was.current
    was.current = { lessonId, current }
    if (selected || missions || !lessonId || before.lessonId !== lessonId || before.current < 0 || before.current === current) return
    const s = useAppStore.getState()
    if (s.progress[lessonId]?.experiments.includes(before.current)) usePractise.getState().setLatch({ lesson: lessonId, index: before.current })
  }, [lessonId, current, missions, selected])
}

/** The experiment after `index` that is not done yet (or the first not done before it); -1 when all are done. */
export function nextExperiment(count: number, index: number, done: readonly number[]): number {
  for (let i = index + 1; i < count; i++) if (!done.includes(i)) return i
  for (let i = 0; i < index; i++) if (!done.includes(i)) return i
  return -1
}

/** Open an experiment by its shareable address. */
export function showExperiment(i: number) {
  const s = useAppStore.getState()
  usePractise.getState().setLatch(null)
  if (s.lessonId) s.navigate({ lessonId: s.lessonId, path: 'try', practice: { kind: 'experiment', index: i } })
}
