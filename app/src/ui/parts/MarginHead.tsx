import type { ReactNode } from 'react'
import { Pips, type Pip } from './Pips'

/**
 * The head of the margin (margin.css .m-head): the item and its place ("Experiment 2 of 5", with a second part in
 * lighter ink), then one pip per item, then anything after them (the Sandbox door, the example list button).
 * "n of N" is said here and nowhere else.
 */
export function MarginHead({ title, sub, pips, pipsLabel = 'Items', wide, children }: { title: ReactNode; sub?: ReactNode; pips?: Pip[]; pipsLabel?: string; wide?: Parameters<typeof Pips>[0]['wide']; children?: ReactNode }) {
  return (
    <div className="m-head">
      <span className="m-t">
        {title}
        {sub && <span>{sub}</span>}
      </span>
      {pips && <Pips label={pipsLabel} pips={pips} wide={wide} />}
      {children}
    </div>
  )
}

export { Pips, type Pip }
