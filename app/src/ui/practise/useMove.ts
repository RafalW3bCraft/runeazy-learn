import type { Lesson, Params } from '@runeazy/learn-engine/types'
import { resetIsTask, shownValue } from '@runeazy/learn-engine/lib/loop'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore, type RunEvent } from '../../store/useAppStore'
import { usePractise } from './state'
import type { TryNow } from './useTry'

/** The move a chart marks: when it was made, and what it was, in words. */
export interface Move {
  t: number
  /** How it was made: by hand, a traffic preset, or set up by "Do it again for me". */
  by: 'hand' | 'setup'
  /** "Cache size 15 → 40", "Traffic 4 → 10", "Failed Cache (Redis)". */
  label: string
  /** "Cache size": the control or part it moved. */
  name: string
  from?: string
  to?: string
  /** The move started the system from empty (Reset): every watched number was 0 at it. */
  fromZero?: boolean
}

/** The events since the last Reset (the live system's clock starts again at 0 there). */
export function sinceReset(events: readonly RunEvent[]): RunEvent[] {
  let at = 0
  events.forEach((e, i) => {
    if (e.kind === 'reset') at = i + 1
  })
  return events.slice(at)
}

/** An event as a move. */
export function moveOf(e: RunEvent, lesson: Lesson): Move | undefined {
  const controls = lesson.scene.sim?.controls ?? []
  if (e.kind === 'set' || e.kind === 'preset') {
    const c = controls.find((x) => x.key === e.key)
    const name = c?.label ?? e.key ?? ''
    const from = shownValue(c, e.from)
    const to = shownValue(c, e.to)
    return { t: e.t, by: 'hand', name, from, to, label: c?.type === 'toggle' ? `${name} ${to}` : `${name} ${from} → ${to}` }
  }
  if (e.kind === 'fail') {
    const n = lesson.scene.nodes.find((x) => x.id === e.key)
    const name = plain(n?.label ?? e.key ?? '')
    return { t: e.t, by: 'hand', name, label: `Failed ${name}` }
  }
  return undefined
}

/** Reset as the experiment's move: the clock starts again at 0, so the move stands at 0, and "was" is the empty start. */
export const RESET_MOVE: Move = { t: 0, by: 'hand', name: 'Reset', label: 'Reset, from empty', fromZero: true }

/** What the move search needs to know of the experiment on screen. */
export interface MoveTask {
  mode: TryNow['mode']
  lesson: Lesson
  controlKey?: string
  fails: readonly string[]
  /** The experiment's task is "Press Reset". */
  resetTask?: boolean
}

/**
 * The last move of the task since the last Reset. When the task is to press Reset, a Reset with no later move of the
 * task is the move itself (it starts the clock again, so the events before it no longer count).
 */
export function lastMove(events: readonly RunEvent[], task: MoveTask): Move | undefined {
  const since = sinceReset(events)
  for (let i = since.length - 1; i >= 0; i--) {
    const e = since[i]
    const mine = task.mode !== 'experiment' ? e.kind !== 'cross' && e.kind !== 'restore' : (task.controlKey && e.key === task.controlKey) || (e.kind === 'fail' && task.fails.includes(e.key ?? ''))
    if (mine) {
      const m = moveOf(e, task.lesson)
      if (m) return m
    }
  }
  if (task.resetTask && since.length < events.length) return RESET_MOVE
  return undefined
}

/**
 * The move to mark on the Watch charts. On an experiment: the last move of the task's control or of a part it takes
 * down (or the Reset, when Reset is the task), or the moment "Do it again for me" set it up, whichever came last. In
 * the Sandbox: the visitor's last move.
 */
export function useMove(t: TryNow | undefined): Move | undefined {
  const events = useAppStore((s) => s.events)
  const params = useAppStore((s) => s.params)
  const setup = usePractise((s) => (t ? s.setups[t.key] : undefined))
  if (!t) return undefined
  const move = lastMove(events, { mode: t.mode, lesson: t.lesson, controlKey: t.control?.key, fails: t.fails, resetTask: t.mode === 'experiment' && resetIsTask(t.experiment?.do) })
  if (setup && t.mode === 'experiment' && (!move || setup.t >= move.t)) {
    const c = t.control
    if (c) {
      const from = shownValue(c, setup.from[c.key])
      const to = shownValue(c, params[c.key])
      return { t: setup.t, by: 'setup', name: c.label, from, to, label: c.type === 'toggle' ? `${c.label} ${to}` : `${c.label} ${from} → ${to}` }
    }
    const part = plain(t.lesson.scene.nodes.find((n) => n.id === t.fails[0])?.label ?? 'the system')
    return { t: setup.t, by: 'setup', name: part, label: t.fails.length ? `Failed ${part}` : 'Set up' }
  }
  return move
}

/** The controls before a set-up, kept so the Do stop and the charts can say what it changed. */
export const paramsNow = (): Params => useAppStore.getState().params
