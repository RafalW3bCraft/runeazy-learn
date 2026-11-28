import type { ReactNode } from 'react'

/** A key cap, 13 px mono, after the word it belongs to inside its button ("Pause Space"). Workbench only, as a rule. */
export function KeyCap({ children, label }: { children: ReactNode; label?: string }) {
  return <kbd aria-label={label}>{children}</kbd>
}
