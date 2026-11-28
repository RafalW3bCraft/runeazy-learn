import type { ReactNode } from 'react'

/** A kicker: a 13 px line over a title or a panel (parts.css .kick). */
export function Kicker({ children }: { children: ReactNode }) {
  return <span className="kick">{children}</span>
}
