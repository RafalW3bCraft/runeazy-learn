import type { InsideView } from '@runeazy/learn-engine/types'
import { touchesOf, touchesSentence, touchWords, type Touch } from '../../lib/touches'

/** One touch: the verb in plain ink, names in mono, a value that is nothing (nil, a miss) in the slow ink. */
function TouchBit({ t }: { t: Touch }) {
  const value = t.value === undefined ? null : t.slow ? <em className="is-slow">{t.value}</em> : t.value
  if (t.verb === 'sets')
    return (
      <span>
        sets {t.name} to <code>{t.value}</code>
      </span>
    )
  if (t.count)
    return (
      <span>
        {touchWords({ ...t, name: '' })}
        <code>{t.name}</code>
      </span>
    )
  if (t.verb === 'asks')
    return (
      <span>
        asks {t.where} <code>{t.name}</code>
      </span>
    )
  return (
    <span>
      {t.verb} {t.where ? `${t.where} ` : ''}
      <code>{t.name}</code>
      {value !== null && <> = {value}</>}
    </span>
  )
}

/** "Line 3 touches: reads key = product:42, asks Redis GET product:42, writes hit = nil, a miss" (04, the strip). */
export function Touches({ view, at }: { view: InsideView; at: number }) {
  const t = touchesOf(view, at)
  return (
    <p className="touches" aria-label={touchesSentence(t)}>
      <b>{t.head}</b>
      {t.touches.map((touch, i) => (
        <TouchBit key={i} t={touch} />
      ))}
    </p>
  )
}
