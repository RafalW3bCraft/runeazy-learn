import type { ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

/** A card (parts.css .card): default, selected (an ink ring and the highlighter halo), lifted. */
export function Card({ selected, lifted, children, className }: { selected?: boolean; lifted?: boolean; children: ReactNode; className?: string }) {
  return <div className={cls('card', selected && 'is-on', lifted && 'is-lift', className)}>{children}</div>
}
