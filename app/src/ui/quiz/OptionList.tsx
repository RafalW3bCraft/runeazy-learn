import { Check, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { canPick, type QuestionLoop } from '../../lib/quizLoop'

const typing = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))
}

/**
 * Predict's options (margin.css .opts.is-loop), numbered 1 to 4, which are also their keys. Each tried option says
 * when: "First answer", "After Think again"; once settled the right one says "Right" and the others rest.
 */
export function OptionList({ options, loop, onPick }: { options: string[]; loop: QuestionLoop; onPick: (j: number) => void }) {
  const now = useRef({ loop, onPick })
  now.current = { loop, onPick }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return
      const j = Number(e.key) - 1
      if (!Number.isInteger(j) || j < 0 || j >= options.length || !canPick(now.current.loop, j)) return
      e.preventDefault()
      now.current.onPick(j)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [options.length])
  return (
    <ol className={cls('opts is-loop', !loop.settled && 'is-open')} aria-label={`Your answer, keys 1 to ${options.length}`}>
      {options.map((text, j) => {
        const o = loop.options[j]
        const open = canPick(loop, j)
        return (
          <li key={j}>
            <button
              type="button"
              className={cls('opt', o.state === 'wrong' && 'is-wrong', o.state === 'right' && 'is-right', o.state === 'rest' && 'is-rest')}
              aria-disabled={!open || undefined}
              aria-keyshortcuts={String(j + 1)}
              aria-label={`${j + 1}. ${text}${o.mark ? `. ${o.mark}` : ''}`}
              onClick={open ? () => onPick(j) : undefined}
            >
              <span className="l" aria-hidden>
                {j + 1}
              </span>
              <span>{text}</span>
              {o.mark && (
                <span className="mk" aria-hidden>
                  {o.state === 'right' ? <Check className="ic is-s" /> : <X className="ic is-s" />}
                  {o.mark}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </ol>
  )
}
