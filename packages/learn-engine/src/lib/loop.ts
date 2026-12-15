import type { Experiment, Guess, Params, SimControl, SolveStep } from '../types'
import { countable } from './metrics'
import { plain } from './text'
import { setupMatches } from './tries'

/**
 * The practise loop of one experiment (DESIGN.md 1 and 3): See, Predict, Do, Watch, Why. Pure: everything here is
 * worked out from the experiment's data (experiments.json, guesses.json, tries.json), the live system's controls and
 * parts, and how long it has held the state the experiment asks for. No store, no DOM.
 */

/** The stop of the loop the learner is at. See is never a stop to wait at: it is the idea, there to replay. */
export type Phase = 'predict' | 'do' | 'watch' | 'why'

export interface LoopInput {
  /** The experiment's guess (guesses.json), or nothing when it has none. */
  guess?: Guess | null
  /** The option picked, if one was. */
  picked?: number
  /** The learner skipped the guess. */
  skipped?: boolean
  /** The experiment is done already (it ticked itself). */
  done?: boolean
  /** Its set-up (tries.json): what the live system must be like. */
  setup?: SolveStep[] | null
  /** The learner has made a move in this experiment since the guess. False keeps Do open even when the state is met. */
  moved?: boolean
  params: Params
  failed: readonly string[]
  /** Seconds the live system has held that state. */
  held: number
  /** Seconds it must hold it before Why opens (the experiment's `wait`). */
  wait: number
}

/** Whether the guess still has to be made: there is one, and it was neither picked nor skipped. */
export const guessOpen = (i: Pick<LoopInput, 'guess' | 'picked' | 'skipped'>) => Boolean(i.guess) && i.picked === undefined && !i.skipped

/** Where the loop is now. */
export function loopPhase(i: LoopInput): Phase {
  if (i.done) return 'why'
  if (guessOpen(i)) return 'predict'
  const met = i.setup ? setupMatches(i.setup, i.params, i.failed) : true
  if (!met || (i.setup && i.moved === false)) return 'do'
  if (i.held >= i.wait) return 'why'
  return 'watch'
}

/** The five stops drawn down the margin, each done, here or to come. */
export type StopState = 'done' | 'here' | 'todo'
export function stopStates(phase: Phase): Record<'See' | 'Predict' | 'Do' | 'Watch' | 'Why', StopState> {
  const order: Phase[] = ['predict', 'do', 'watch', 'why']
  const at = order.indexOf(phase)
  const of = (p: Phase): StopState => (order.indexOf(p) < at ? 'done' : order.indexOf(p) === at ? 'here' : 'todo')
  return { See: 'done', Predict: of('predict'), Do: of('do'), Watch: of('watch'), Why: of('why') }
}

/** The LoopStop's name for a phase. */
export const STOP_OF: Record<Phase, 'Predict' | 'Do' | 'Watch' | 'Why'> = { predict: 'Predict', do: 'Do', watch: 'Watch', why: 'Why' }

/** The names an experiment's words set in bold: the controls and parts it is about. */
const boldIn = (text: string) => [...text.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1].trim())

/**
 * The control the task is about (DESIGN.md 5, the second thing the highlighter marks): the control its words name in
 * bold, or else the first control its set-up moves away from where it starts. Nothing when the task moves no control
 * (it fails a part, say).
 */
export function taskControl(experiment: Pick<Experiment, 'do'> | undefined, controls: readonly SimControl[], setup?: SolveStep[] | null): SimControl | undefined {
  if (!experiment) return undefined
  const named = boldIn(experiment.do.join(' ')).map((b) => b.toLowerCase())
  const byName = controls.find((c) => named.includes(c.label.toLowerCase()))
  if (byName) return byName
  for (const step of setup ?? []) {
    if (!('set' in step)) continue
    const c = controls.find((x) => x.key in step.set && step.set[x.key] !== x.default)
    if (c) return c
  }
  return undefined
}

/** The value the set-up asks of a control, if it names one. */
export function taskValue(setup: SolveStep[] | null | undefined, key: string): Params[string] | undefined {
  let value: Params[string] | undefined
  for (const step of setup ?? []) if ('set' in step && key in step.set) value = step.set[key]
  return value
}

/** The parts the set-up takes down: their Fail buttons are part of the task. */
export const taskFails = (setup: SolveStep[] | null | undefined): string[] => (setup ?? []).flatMap((s) => ('fail' in s ? s.fail : []))

/** One piece of the task's title: plain words, a part's name in bold, or the task's control in the highlighter. */
export interface TitlePiece {
  text: string
  kind?: 'b' | 'hl'
}

/**
 * The task as a title: the experiment's `do` lines as one sentence, the names in bold made plain ("CACHE (REDIS)" is
 * "Cache (Redis)"), and the name of a control in the highlighter. No words are added.
 */
export function taskTitle(lines: readonly string[], controls: readonly SimControl[]): TitlePiece[] {
  // Reset is a control too when the task is to press it (the run's Reset button, DESIGN.md 5).
  const labels = [...controls.map((c) => c.label.toLowerCase()), ...(resetIsTask(lines) ? ['reset'] : [])]
  const out: TitlePiece[] = []
  lines.join(' ').split(/\*\*(.+?)\*\*/).forEach((part, i) => {
    if (!part) return
    if (i % 2 === 0) out.push({ text: part })
    else if (labels.includes(part.trim().toLowerCase())) out.push({ text: part, kind: 'hl' })
    else out.push({ text: part === part.toUpperCase() ? plain(part) : part, kind: 'b' })
  })
  return out
}

/** The task in plain words, for a tooltip, a Then line or a screen reader. */
export const taskText = (lines: readonly string[], controls: readonly SimControl[]) => taskTitle(lines, controls).map((p) => p.text).join('')

/** The settle: how long the numbers have had, out of how long they need, and how long until Why opens. */
export function settle(held: number, wait: number): { held: number; wait: number; left: number; part: number } {
  const h = Math.max(0, Math.min(held, wait))
  return { held: Math.floor(h), wait, left: Math.max(0, Math.ceil(wait - h)), part: wait > 0 ? h / wait : 1 }
}

/** A control's value in words: "15", "on", "Round robin". */
export function shownValue(control: SimControl | undefined, value: Params[string] | undefined): string {
  if (value === undefined) return ''
  if (typeof value === 'boolean') return value ? 'on' : 'off'
  if (control?.type === 'select') return control.options.find(([v]) => v === value)?.[1] ?? String(value)
  return String(value)
}

/** "14 s ago", "1 min ago": how long ago a moment of the live system's clock was. */
export function ago(then: number, now: number): string {
  const s = Math.max(0, Math.round(now - then))
  if (s < 60) return `${s} s ago`
  return `${Math.round(s / 60)} min ago`
}

// ── charts ───────────────────────────────────────────────────────────────────────────────────────────────

/** One sample of a live number: when (the live system's clock) and its value. */
export interface Sample {
  t: number
  v: number
}

/** Seconds between samples of the metric history (2 a second, the store's HISTORY_EVERY). */
export const EVERY = 0.5

/** The samples of a history that fall in the last `seconds`, given the time of its last sample. */
export function windowOf(history: readonly number[] | undefined, at: number, seconds: number): Sample[] {
  if (!history?.length) return []
  const n = history.length
  const out: Sample[] = []
  for (let i = 0; i < n; i++) {
    const t = at - (n - 1 - i) * EVERY
    if (t >= at - seconds - 1e-9) out.push({ t, v: history[i] })
  }
  return out
}

/** The value a history had at moment `t` (the last sample at or before it), else its first. */
export function valueAt(samples: readonly Sample[], t: number): number | undefined {
  let found: number | undefined
  for (const s of samples) if (s.t <= t + 1e-9) found = s.v
  return found ?? samples[0]?.v
}

/** Seconds after a start or a Reset while rates still ramp up from 0: not a baseline to compare a move with. */
export const WARM_UP = 6
/** Seconds before a move whose mean is the "was" of a Watch item. */
export const BEFORE = 10

/** The samples after the warm-up: what a chart draws and a "was" reads, so the start of the run is not read as a change. */
export const settled = (samples: readonly Sample[]): Sample[] => samples.filter((s) => s.t >= WARM_UP - 1e-9)

/**
 * The value a number had before a move at `t`: the mean of the settled samples in the 10 s before it. A move made
 * during the warm-up has no settled baseline: then the last sample before the move, as before.
 */
export function wasBefore(samples: readonly Sample[], t: number): number | undefined {
  const window = settled(samples).filter((s) => s.t < t - 1e-9 && s.t >= t - BEFORE - 1e-9)
  if (!window.length) return valueAt(samples, t - 0.25)
  return window.reduce((n, s) => n + s.v, 0) / window.length
}

/** Seconds at the end of a run whose mean is the "now" of a Watch item, once a move has been made. */
export const AFTER = 5

/**
 * The value a number has now, after a move at `t`: the mean of the samples of the last 5 s that come after the move,
 * so one noisy sample does not read as the result. Before any sample after the move: the last sample.
 */
export function nowAfter(samples: readonly Sample[], t: number, end: number): number | undefined {
  const window = samples.filter((s) => s.t > t + 1e-9 && s.t >= end - AFTER - 1e-9)
  if (!window.length) return samples[samples.length - 1]?.v
  return window.reduce((n, s) => n + s.v, 0) / window.length
}

/**
 * The measured result of a watched number, in words, for Why: "Database reads / s fell from 2.4 to 0.9 on average".
 * A change under 3% of the larger value is "stayed about".
 */
export function measuredLine(name: string, was: number | undefined, now: number | undefined, wasText: string, nowText: string): string | undefined {
  if (was === undefined || now === undefined || !Number.isFinite(was) || !Number.isFinite(now)) return undefined
  const big = Math.max(Math.abs(was), Math.abs(now))
  if (wasText === nowText || Math.abs(now - was) <= 0.03 * big) return `${name} stayed about ${nowText}`
  return `${name} ${now > was ? 'rose' : 'fell'} from ${wasText} to ${nowText} on average`
}

/**
 * A y-scale for the Workbench chart: from 0 (or the lowest value, when it is below 0) to a round top that holds the
 * highest value, in two steps of 1, 2, 2.5 or 5 times a power of ten (0, 50, 100; 0, 2, 4; 0, 500, 1000).
 */
export function niceScale(values: readonly number[]): { min: number; max: number; ticks: number[] } {
  const hi = Math.max(0, ...values)
  const lo = Math.min(0, ...values)
  const span = hi - lo || 1
  const raw = span / 2
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw - 1e-9) ?? 10 * mag
  const min = lo < 0 ? -Math.ceil(-lo / step) * step : 0
  const ticks = [min, min + step, min + 2 * step]
  while (ticks[ticks.length - 1] < hi - 1e-9) ticks.push(ticks[ticks.length - 1] + step)
  return { min, max: ticks[ticks.length - 1], ticks }
}

/** A chart's line in its own units: x from 0 (the window's start) to `w`, y from `h` (the scale's min) to 0. */
export function linePoints(samples: readonly Sample[], end: number, seconds: number, scale: { min: number; max: number }, w: number, h: number, x0 = 0, y0 = 0): string {
  const span = scale.max - scale.min || 1
  return samples
    .map((s) => {
      const x = x0 + ((s.t - (end - seconds)) / seconds) * w
      const y = y0 + h - ((s.v - scale.min) / span) * h
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

/** Where a moment falls across a window, from 0 (its start) to 1 (now); undefined when it is outside it. */
export function moveAt(t: number | undefined, end: number, seconds: number): number | undefined {
  if (t === undefined) return undefined
  const f = (t - (end - seconds)) / seconds
  return f >= 0 && f <= 1 ? f : undefined
}

/** A number written the way the stat writes its own value ("79%", "0.8", "510 ms"): its decimals and its ends. */
export function formatLike(n: number | undefined, like: string | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return ''
  const c = like ? countable(like) : null
  const digits = c ? c.digits : Number.isInteger(n) ? 0 : 1
  return `${c?.before ?? ''}${n.toFixed(digits)}${c?.after.trim() === '%' ? '%' : ''}`
}

/**
 * One precision per watched number, the same on the stage and in Watch (DESIGN.md 7): whole percents, one decimal
 * for a rate ("Database reads / s 2.0 → 0.8", never "2 → 1"), and whole numbers for counts.
 */
export function metricDigits(label: string, like: string | undefined): number {
  if (/%\s*$/.test(like ?? '')) return 0
  if (/\/\s*s\b|per second/i.test(label) || /\/\s*s\b/.test(like ?? '')) return 1
  return like ? (countable(like)?.digits ?? 0) : 0
}

/** A watched number in its metric's one precision, its unit kept as the stat shows it (a % sign). */
export function formatWatch(n: number | undefined, label: string, like: string | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return ''
  const c = like ? countable(like) : null
  return `${c?.before ?? ''}${n.toFixed(metricDigits(label, like))}${c?.after.trim() === '%' ? '%' : ''}`
}

/**
 * What Watch reads as a number's "now", and what the stage's label shows for a watched number: the mean of the last
 * AFTER seconds that come after the move (nowAfter), from the same history, so the two never disagree. Paused, with
 * a move made since the last sample, no sample can come: nothing, so the label shows the live value at once.
 */
export function watchedNow(history: readonly number[] | undefined, end: number, moveT: number | undefined, paused = false): number | undefined {
  if (paused && moveT !== undefined && moveT >= end - 1e-9) return undefined
  const all = windowOf(history, end, 60)
  return nowAfter(all, moveT ?? -Infinity, end)
}

/** The task is to press Reset ("Press **Reset**, then ..."): the toolbar's Reset is then ringed as the task's control. */
export const resetIsTask = (lines: readonly string[] | undefined) => /^press \*{0,2}reset\b/i.test(lines?.[0]?.trim() ?? '')

/** Replace old transport instructions at the point where the learner sees the activity. */
export function guidedWalkWords(text: string): string {
  return text.replace(/\b(?:press|click|tap) \*{0,2}(?:play|run)\b\*{0,2}/gi, 'Start')
}

export function guidedTaskWords(text: string): string {
  return text.replace(/\b(?:press|click|tap) \*{0,2}(play|run|reset)\b\*{0,2}/gi, (_, action: string) =>
    action.toLowerCase() === 'reset' ? 'Choose Next to reset the system' : 'Choose Next to start the simulation')
}
