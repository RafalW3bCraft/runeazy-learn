import type { ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

export interface SegOption<T extends string | number> {
  value: T
  label: ReactNode
  /** Its name for a screen reader and the tooltip, when the label is short ("1x"). */
  title?: string
}

/** A segmented choice (parts.css .seg): the one that is on is filled with ink, never the highlighter. */
export function Seg<T extends string | number>({
  label,
  options,
  value,
  onChange,
  small,
  className,
}: {
  /** What the group chooses, for a screen reader: "Speed", "Show as". */
  label: string
  options: SegOption<T>[]
  value: T | undefined
  onChange: (value: T) => void
  small?: boolean
  className?: string
}) {
  return (
    <div className={cls('seg', small && 'is-s', className)} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.value)} type="button" className={cls(o.value === value && 'is-on')} aria-pressed={o.value === value} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
