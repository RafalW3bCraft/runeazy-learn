import type { ReactNode } from 'react'
import { cls } from '../lib/cls'

/** A numbered balloon (parts.css .bal): plain, on (the highlighter: Watch A and B, the message in flight), done (ink), to do (dashed). */
export function Balloon({ state = 'plain', children, label, className }: { state?: 'plain' | 'on' | 'done' | 'todo'; children: ReactNode; label?: string; className?: string }) {
  return (
    <span className={cls('bal', state !== 'plain' && `is-${state}`, className)} aria-label={label} role={label ? 'img' : undefined}>
      {children}
    </span>
  )
}
