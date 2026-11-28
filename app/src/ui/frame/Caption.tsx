import type { ReactNode } from 'react'

/** The visual's main heading, followed by its explanation and status or progress. */
export function Caption({ kicker, claim, evidence }: { kicker?: ReactNode; claim: ReactNode; evidence?: ReactNode }) {
  return (
    <>
      <h1 className="cap-h lesson-heading">{claim}</h1>
      {evidence && <p className="cap-e">{evidence}</p>}
      {kicker && <div className="cap-k">{kicker}</div>}
    </>
  )
}
