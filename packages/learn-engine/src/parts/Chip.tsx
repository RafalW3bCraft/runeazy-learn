import type { ReactNode } from 'react'
import { cls } from '../lib/cls'

/** What a chip marks: plain, an answer (green), the slow path (orange), failed (red), background work (blue), the task (the highlighter). */
export type ChipKind = 'plain' | 'answer' | 'slow' | 'failed' | 'background' | 'task'

const CLASS: Record<ChipKind, string | undefined> = { plain: undefined, answer: 'is-ok', slow: 'is-slow', failed: 'is-bad', background: 'is-work', task: 'is-signal' }

/** A 13 px chip in sentence case (parts.css .chip). */
export function Chip({ kind = 'plain', children, className, title }: { kind?: ChipKind; children: ReactNode; className?: string; title?: string }) {
  return (
    <span className={cls('chip', CLASS[kind], className)} title={title}>
      {children}
    </span>
  )
}
