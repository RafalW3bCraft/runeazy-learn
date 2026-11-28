import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

const SIZE = 5
/** Requests arriving in each second, from second 1. */
const ARRIVALS = [6, 1, 0, 0, 3]

export interface Second {
  t: number
  /** Tokens in the bucket after this second. */
  tokens: number
  ok: number
  refused: number
}

/** The bucket second by second: +1 token a second up to 5, then each request spends one or is refused. */
export function bucketAt(n: number): Second[] {
  const out: Second[] = []
  let tokens = SIZE
  for (let t = 1; t <= n && t <= ARRIVALS.length; t++) {
    // The bucket is full at the start; from the second second on, one token drips in each second.
    if (t > 1) tokens = Math.min(SIZE, tokens + 1)
    const ok = Math.min(tokens, ARRIVALS[t - 1])
    tokens -= ok
    out.push({ t, tokens, ok, refused: ARRIVALS[t - 1] - ok })
  }
  return out
}

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  const seconds = bucketAt(Math.min(step, ARRIVALS.length))
  const now = seconds[seconds.length - 1]
  const tokens = now ? now.tokens : SIZE
  const ok = seconds.reduce((n, s) => n + s.ok, 0)
  const refused = seconds.reduce((n, s) => n + s.refused, 0)
  if (phone) return <div className="mobile-detail is-single-diagram" role="group" aria-label="A token bucket of 5 tokens">
    <p><strong>{tokens} of {SIZE}</strong> tokens available</p>
    <ul className="token-supply" aria-hidden="true">
      {Array.from({ length: SIZE }, (_, i) => <li key={i} data-filled={i < tokens} />)}
    </ul>
    {seconds.length > 0 && <ol className="message-rows" aria-label="Requests by second">
      {seconds.map(s => <li key={s.t} className={s === now ? 'diagram-reveal' : undefined}>
        <span>Second {s.t}</span>
        <strong>{s.ok || s.refused ? `${s.ok} served · ${s.refused} refused` : 'No requests · token saved'}</strong>
      </li>)}
    </ol>}
    <p>{ok} served · {refused} refused with 429</p>
  </div>
  return (
    <svg viewBox="0 0 800 400" className="xv" role="img" aria-label="A token bucket of 5 tokens">
      {/* The tap: one token a second */}
      <text x={150} y={42} textAnchor="middle" className="xv-small">
        +1 token every second
      </text>
      <path d="M150 52 L150 84" className="xv-arrow" markerEnd="url(#xv-bhead)" />
      {/* The bucket */}
      <path d="M70 100 L90 330 L210 330 L230 100" className="xv-bucket" />
      <text x={150} y={360} textAnchor="middle" className="xv-label">
        {tokens} of {SIZE} tokens
      </text>
      {Array.from({ length: SIZE }, (_, i) => (
        <circle key={i} cx={150} cy={302 - i * 44} r={18} className={i < tokens ? 'xv-token' : 'xv-token is-empty'} />
      ))}
      {/* The seconds, left to right */}
      <text x={300} y={42} className="xv-label xv-strong">
        Requests, second by second
      </text>
      {ARRIVALS.map((n, i) => {
        const s = seconds[i]
        return (
          <g key={i}>
            <text x={300} y={92 + i * 56} className={s ? 'xv-label' : 'xv-small'}>
              second {i + 1}
            </text>
            {Array.from({ length: n }, (_, j) => {
              const shown = Boolean(s)
              const good = shown && j < s!.ok
              return (
                <g key={j} className="xv-pop" style={{ opacity: shown ? 1 : 0.25 }}>
                  <rect x={400 + j * 62} y={70 + i * 56} width={54} height={34} rx={6} className={!shown ? 'xv-slot' : good ? 'xv-key is-hit' : 'xv-key is-miss'} />
                  <text x={427 + j * 62} y={92 + i * 56} textAnchor="middle" className={!shown ? 'xv-small' : good ? 'xv-hit' : 'xv-miss'}>
                    {!shown ? 'req' : good ? 'OK' : '429'}
                  </text>
                </g>
              )
            })}
            {n === 0 && s && (
              <text x={400} y={92 + i * 56} className="xv-small">
                no requests: the bucket refills
              </text>
            )}
          </g>
        )
      })}
      <text x={300} y={380} className="xv-label">
        Served <tspan className="xv-hit">{ok}</tspan> · refused with 429 <tspan className="xv-miss">{refused}</tspan>
      </text>
      <defs>
        <marker id="xv-bhead" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={8} markerHeight={8} orient="auto">
          <path d="M0 0 L10 5 L0 10 z" className="xv-headfill" />
        </marker>
      </defs>
    </svg>
  )
}

export const TOKEN_BUCKET: Explainer = {
  kind: 'Bucket',
  singleView: true,
  title: 'A token bucket: 5 tokens, +1 a second',
  steps: [
    'Each client has a bucket of tokens. This one holds at most 5 (the burst) and gains 1 token every second (the rate). It starts full.',
    'Second 1: a burst of 6 requests. Each spends one token: the first 5 are served, and the bucket is now empty, so the 6th is refused with 429 Too Many Requests.',
    'Second 2: one token drips in, and one request arrives to spend it. Served, and the bucket is empty again.',
    'Second 3: nobody asks. The bucket keeps the token that dripped in.',
    'Second 4: still quiet. Two tokens saved up.',
    'Second 5: three requests arrive, and three tokens are there for them (two saved, one new). All three are served.',
    'So a quiet client can save up for a short burst of up to 5, but over time nobody gets more than 1 request a second.',
  ],
  View,
}
