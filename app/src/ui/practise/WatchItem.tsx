import { ArrowRight } from 'lucide-react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { formatWatch, settled, wasBefore, watchedNow, windowOf, type Sample } from '@runeazy/learn-engine/lib/loop'
import { statKey, statNumber } from '@runeazy/learn-engine/lib/metrics'
import type { Stat } from '@runeazy/learn-engine/sim/types'
import { plain } from '@runeazy/learn-engine/lib/text'
import { experimentWatch } from '@runeazy/learn-engine/lib/watch'
import { useAppStore } from '../../store/useAppStore'
import { Balloon } from '../parts'
import type { Move } from './useMove'
import type { TryNow } from './useTry'
import { WatchChart } from './WatchChart'
import { WorkbenchChart } from './WorkbenchChart'

const NO_HISTORY: number[] = []

/** Keep the readings tied to the displayed experiment while its result is open. */
export function useExperimentReadings(t: TryNow | undefined, move: Move | undefined) {
  const experiment = t?.mode === 'experiment' && !t.locked ? t.experiment : undefined
  const keyA = useAppStore(s => experimentWatch(experiment, s.stats).A)
  const keyB = useAppStore(s => experimentWatch(experiment, s.stats).B)
  return [useWatched(t?.lesson, keyA, move), useWatched(t?.lesson, keyB, move)] as const
}

/** A watched live number: its name and part, its samples over the last minute, and its value at the move and now. */
export interface Watched {
  name: string
  part?: string
  samples: Sample[]
  end: number
  was?: string
  now: string
  /** The same as numbers: the mean of the 10 s before the move, and of the last 5 s after it. */
  wasValue?: number
  nowValue?: number
  /** The number is a percentage: a Workbench chart's title names its unit ("Cache hit rate, %", 12). */
  percent?: boolean
}

/** One watched number (a statKey, as `watchKeysNow` gives it), read from the metric history. */
export function useWatched(lesson: Lesson | undefined, key: string | undefined, move: Move | undefined): Watched | undefined {
  const stat = useAppStore((s) => s.stats.find((x) => statKey(x) === key))
  const history = useAppStore((s) => (key ? (s.history[key] ?? NO_HISTORY) : NO_HISTORY))
  const end = useAppStore((s) => s.historyAt)
  const paused = useAppStore((s) => !s.playing)
  return readWatched(lesson, key, stat, history, end, move, paused)
}

/** useWatched worked out from what it reads from the store. */
export function readWatched(
  lesson: Lesson | undefined,
  key: string | undefined,
  stat: Stat | undefined,
  history: readonly number[],
  end: number,
  move: Move | undefined,
  paused: boolean,
): Watched | undefined {
  if (!lesson || !key) return undefined
  const [node, label] = key.split('|')
  const all = windowOf(history, end, 60)
  const last = all[all.length - 1]?.v
  // After a Reset the system starts from empty: "was" is that empty start, not a sample of the old run.
  const at = move ? (move.fromZero ? 0 : wasBefore(all, move.t)) : undefined
  // The same number the stage's label shows for a watched number (watchedNow): the mean of the last 5 s after the
  // move, or, paused with no sample since the move, the live value.
  const after = watchedNow(history, end, move?.t, paused) ?? (paused && stat ? statNumber(stat) : undefined)
  // The chart starts at the first settled sample: the ramp from 0 after a start is not drawn as a change.
  const calm = settled(all)
  const samples = calm.length >= 2 ? calm : all
  const part = lesson.scene.nodes.find((n) => n.id === (stat?.node ?? node))
  return {
    name: stat?.label ?? label,
    part: part ? plain(part.label ?? part.id) : undefined,
    samples,
    end,
    was: at === undefined ? undefined : formatWatch(at, stat?.label ?? label, stat?.value),
    now: after !== undefined ? formatWatch(after, stat?.label ?? label, stat?.value) : formatWatch(last, stat?.label ?? label, stat?.value) || (stat?.value ?? ''),
    wasValue: at,
    nowValue: after ?? last,
    percent: /%\s*$/.test(String(stat?.value ?? '')),
  }
}

/**
 * A Watch item (DESIGN.md 7): its key (A or B) on the highlighter, the number's name and part, was → now, and its
 * chart. Guided: 30 s, the move named above the plot. Workbench (`pro`): a y-scale, a minute, the move labelled.
 */
export function WatchItem({ letter, w, move, pro }: { letter: 'A' | 'B'; w: Watched; move?: Move; pro?: boolean }) {
  const mark = move ? { t: move.t, label: pro ? move.label : move.name === 'Reset' ? 'you pressed Reset' : `you moved ${move.name}` } : undefined
  return (
    <div className={cls('w-item', pro && 'is-pro')}>
      <Balloon state="on">{letter}</Balloon>
      <span className="name">
        {w.name}
        {pro && w.percent ? ', %' : ''}
        {w.part && <small>on {w.part}</small>}
      </span>
      <span className="delta">
        {w.was !== undefined && (
          <>
            <s>{w.was}</s>
            <ArrowRight className="ic is-s" aria-label="to" />
          </>
        )}
        <b>{w.now}</b>
      </span>
      {pro ? (
        <div className="wbox">
          <WorkbenchChart name={w.name} samples={w.samples} end={w.end} move={mark} percent={w.percent} />
        </div>
      ) : (
        <WatchChart name={w.name} samples={w.samples.filter((s) => s.t >= w.end - 30)} end={w.end} move={mark} percent={w.percent} />
      )}
    </div>
  )
}
