import { Check, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

/** One pip: an item of a step (an idea, an experiment, a question), 32 px. */
export interface Pip {
  state: 'done' | 'here' | 'todo' | 'right' | 'wrong'
  /** Its name, shown as the tooltip and read out: "2. Drag Cache size to 40 items." */
  title: string
  /** Pressing it goes there. */
  onClick?: () => void
}

/**
 * One pip per item, in order (margin.css .pips): done (an ink tick), here (the highlighter), to do, right, wrong.
 * The wide pip at the end (the Sandbox of Try it) carries its word, which never drops.
 */
export function Pips({ label, pips, wide }: { label: string; pips: Pip[]; wide?: { label: ReactNode; title: string; here?: boolean; onClick?: () => void } }) {
  return (
    <ol className="pips" aria-label={label}>
      {pips.map((p, i) => {
        const mark = p.state === 'done' || p.state === 'right' ? <Check className="ic" aria-hidden /> : p.state === 'wrong' ? <X className="ic" aria-hidden /> : i + 1
        const state = p.state === 'todo' ? undefined : `is-${p.state}`
        return (
          <li key={i} className={cls('pip', state)} aria-current={p.state === 'here' ? 'step' : undefined} title={p.title}>
            {p.onClick ? (
              <button type="button" className="pip-b" onClick={p.onClick} aria-label={p.title}>
                {mark}
              </button>
            ) : (
              mark
            )}
          </li>
        )
      })}
      {wide && (
        <li className={cls('pip', 'is-wide', wide.here && 'is-here')} title={wide.title} aria-current={wide.here ? 'step' : undefined}>
          {wide.onClick ? (
            <button type="button" className="pip-b" onClick={wide.onClick} aria-label={wide.title}>
              {wide.label}
            </button>
          ) : (
            wide.label
          )}
        </li>
      )}
    </ol>
  )
}
