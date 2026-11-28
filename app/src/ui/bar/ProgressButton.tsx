import { useMemo, useState } from 'react'
import { COURSE } from '../../lib/course'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { player } from '../../lib/gameFacts'
import { useAppStore } from '../../store/useAppStore'
import { ProgressSheet } from '../ProgressSheet'

/** A ring, filled as far as the topics done: 18 px. */
export function ProgressRing({ done, total }: { done: number; total: number }) {
  const c = 2 * Math.PI * 7
  const d = total ? (done / total) * c : 0
  return (
    <svg className="ring" viewBox="0 0 18 18" aria-hidden>
      <circle className="t" cx="9" cy="9" r="7" />
      <circle className="v" cx="9" cy="9" r="7" strokeDasharray={`${d.toFixed(1)} ${(c - d + 1).toFixed(1)}`} />
    </svg>
  )
}

/** Progress in the bar: a ring and "5 of 48 done". It opens the progress sheet: the streak, goals and badges. */
export function ProgressButton({ compact }: { compact?: boolean }) {
  const progress = useAppStore((s) => s.progress)
  const game = useAppStore((s) => s.game)
  const done = useMemo(() => player(progress, game).facts.complete, [progress, game])
  const [open, setOpen] = useState(false)
  // What was just won (points, a badge, a level) is shown here, in the bar, not as a note over the frame.
  const news = useAppStore((s) => s.toasts[s.toasts.length - 1])
  const total = COURSE.length
  return (
    <>
      <button
        type="button"
        className={cls('pick', compact && 't44', news && 'has-news')}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Progress: ${done} of ${total} topics done.${news ? ` New: ${news.title}.` : ''} Open progress, streak and badges`}
        title={news ? `New: ${news.title}${news.text ? `. ${news.text}` : ''}` : undefined}
        onClick={() => setOpen(true)}
      >
        {/* The new-progress dot sits on the ring, never on the words. */}
        <span className="ring-w">
          <ProgressRing done={done} total={total} />
          {news && <i className="pick-news" aria-hidden />}
        </span>
        <b className="num">{done}</b>
        {!compact && <span className="pick-k">of {total} done</span>}
      </button>
      {open && <ProgressSheet onClose={() => setOpen(false)} />}
    </>
  )
}
