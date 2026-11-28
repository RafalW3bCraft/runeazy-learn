import { settle } from '@runeazy/learn-engine/lib/loop'

/** The numbers settling (DESIGN.md 3, Watch): a bar, "14 of 20 s, Why opens in 6 s". */
export function SettleMeter({ held, wait, label = 'Collecting readings' }: { held: number; wait: number; label?: string }) {
  const s = settle(held, wait)
  return (
    <div className="settle" role="status" aria-label={`${label}: ${s.held} of ${s.wait} seconds`}>
      <span>{label}</span>
      <span className="bar-t" aria-hidden>
        <i style={{ width: `${(s.part * 100).toFixed(0)}%` }} />
      </span>
      <span>
        <b className="num">{s.held}</b> of {s.wait} s{s.left > 0 ? `, about ${s.left} s remaining` : ', readings ready'}
      </span>
    </div>
  )
}
