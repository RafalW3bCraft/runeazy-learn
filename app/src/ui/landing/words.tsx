import { Fragment, type ReactNode } from 'react'

/**
 * A lesson's line with its **bold** names as bold (or as the highlighter, for the task's own control): the lessons
 * write names of controls and parts that way.
 */
export function Bold({ text, hl }: { text: string; hl?: boolean }): ReactNode {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
    i % 2 ? (
      hl ? (
        <span key={i} className="hl">
          {part}
        </span>
      ) : (
        <b key={i}>{part}</b>
      )
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  )
}

/** A watched number the way the strip shows it: whole when large, one decimal when small, with its unit. */
export function shownNumber(v: number | undefined, percent = false) {
  if (v === undefined || !Number.isFinite(v)) return '...'
  const n = Math.abs(v) >= 10 || percent ? String(Math.round(v)) : v.toFixed(1)
  return percent ? `${n}%` : n
}
