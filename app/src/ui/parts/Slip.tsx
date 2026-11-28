import type { ReactNode } from 'react'

/** A slip at the foot of the margin (margin.css .panel.slip): the part that was clicked, the canvas's selected part. */
export function Slip({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className="panel slip">
      <span className="p-h">{title}</span>
      {children}
    </div>
  )
}
