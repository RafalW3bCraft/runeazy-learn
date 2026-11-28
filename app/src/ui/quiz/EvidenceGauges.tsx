import { useMemo } from 'react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { chartOf, evidenceSentence, mostMoved, said, watchedNames, type Reading } from '../../lib/quizLoop'
import { quizWatch } from '@runeazy/learn-engine/lib/watch'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useAppStore } from '../../store/useAppStore'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { readingsOf, useQuizView } from './useQuiz'

/** Samples of history in a gauge's chart: 30 s at 2 a second. */
const WINDOW = 60
/** Seconds between samples of the history (the store samples at 2 Hz). */
const EVERY = 0.5

/** One gauge (margin.css .gauge): the number big, what it was, and a small chart with the move marked. */
function Gauge({ reading, was, watch, samples, since }: { reading: Reading; was?: Reading; watch?: boolean; samples: number[]; since?: number }) {
  const chart = chartOf(samples, 160, 52, since)
  return (
    <div className={cls('gauge', watch && 'is-watch')}>
      <span className="g-n">
        {watch && <Balloon state="on" label="Watch A">A</Balloon>}
        {reading.label}
      </span>
      <span className="g-v">
        {said(reading.shown)}
        {was && <small>was {said(was.shown)}</small>}
      </span>
      <svg viewBox="0 0 160 52" preserveAspectRatio="none" aria-hidden>
        <line className="ax" x1="0" y1="51.5" x2="160" y2="51.5" />
        {chart?.move !== undefined && <line className="mv" x1={chart.move} y1="0" x2={chart.move} y2="52" />}
        {chart && <path className="ln" d={chart.d} />}
      </svg>
    </div>
  )
}

/**
 * The quiz's strip when the question has a replay (05): the replay's number keyed A, big, with what it was and its
 * chart; the next number that moved most; the evidence sentence made from the numbers; Play it again and Pause.
 * Before the answer it shows the number live and says what will happen.
 */
export function EvidenceGauges({ lesson, question, settled }: { lesson: Lesson; question: number; settled: boolean }) {
  const q = lesson.quiz[question]
  const stats = useAppStore((s) => s.stats)
  const history = useAppStore((s) => s.history)
  const historyAt = useAppStore((s) => s.historyAt)
  const rps = useAppStore((s) => s.params.rps)
  const moved = useQuizView((v) => (v.moved && v.moved.lessonId === lesson.meta.id && v.moved.question === question ? v.moved : null))
  const warming = useQuizView((v) => (v.warming && v.warming.lessonId === lesson.meta.id && v.warming.question === question ? v.warming : null))
  const simTime = useAppStore((s) => s.simTime)
  const now = useMemo(() => readingsOf(stats), [stats])
  const keyA = quizWatch(q, stats).A
  const a = now.find((r) => r.key === keyA)
  const started = Boolean(moved || warming)
  const live = settled && moved
  const wasA = live ? moved.was.find((r) => r.key === keyA) : undefined
  const b = live ? mostMoved(moved.was, now, keyA, watchedNames(lesson)) : undefined
  const since = live ? Math.round((historyAt - moved.t) / EVERY) : undefined
  const samples = (key?: string) => (key ? (history[key] ?? []).slice(-WINDOW) : [])
  const sentence = !settled
    ? 'Answer first to unlock the replay.'
    : a && wasA
      ? evidenceSentence(wasA, a, rps)
      : warming
        ? `Warming up the system first, so its numbers are steady. The replay fails the part in ${Math.max(1, Math.ceil(warming.until - simTime))} s.`
        : started ? 'The replay is running and the readings are coming in.' : 'Run the replay to see which readings change.'
  return (
    <div className="evid">
      {a ? <Gauge reading={a} was={wasA} watch samples={samples(a.key)} since={since} /> : <div />}
      {b ? <Gauge reading={b} was={moved?.was.find((r) => r.key === b.key)} samples={samples(b.key)} since={since} /> : <div />}
      <div className="ev-say">
        <p aria-live="polite">{sentence}</p>
      </div>
    </div>
  )
}
