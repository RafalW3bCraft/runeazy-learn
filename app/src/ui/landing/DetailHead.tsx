import type { ReactNode } from 'react'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'

/** The head of a detail (07): its letter in a balloon, its kicker and title (with what goes `under` it), and what it says, on the right. */
export function DetailHead({ letter, kicker, title, under, children }: { letter: string; kicker: string; title: string; under?: ReactNode; children: ReactNode }) {
  return (
    <div className="det-h">
      <Balloon>{letter}</Balloon>
      <div>
        <span className="kick">
          Detail {letter} · {kicker}
        </span>
        <h2>{title}</h2>
        {under}
      </div>
      <div className="lp-det-p">{children}</div>
    </div>
  )
}
