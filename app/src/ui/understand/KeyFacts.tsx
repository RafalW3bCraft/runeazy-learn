import { cls } from '@runeazy/learn-engine/lib/cls'

/** "Key facts" (10): the step's facts as a two-column grid of name over value, values in mono. */
export function KeyFacts({ facts, title = 'Key facts' }: { facts: [string, string][] | undefined; title?: string }) {
  if (!facts?.length) return null
  return (
    <div className="panel">
      <span className="p-h">{title}</span>
      <div role="list" className={cls('kfacts', facts.length === 1 && 'is-1')}>
        {facts.map(([name, value], i) => (
          <div key={i} role="listitem">
            <span>{name}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    </div>
  )
}
