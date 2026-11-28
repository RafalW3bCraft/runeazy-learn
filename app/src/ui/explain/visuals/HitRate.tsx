import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

/** Twelve reads of a product page, in order: the first of each product misses, a repeat hits. */
const READS = ['p1', 'p2', 'p3', 'p1', 'p2', 'p4', 'p1', 'p3', 'p2', 'p1', 'p4', 'p2']
const HIT_MS = 1
const MISS_MS = 50
/** How many reads each step has added. */
const SHOWN = [0, 3, 6, 9, 12, 12]

export function hitsAt(n: number) {
  const seen = new Set<string>()
  const cells = READS.slice(0, n).map((r) => {
    const hit = seen.has(r)
    seen.add(r)
    return { r, hit }
  })
  const hits = cells.filter((c) => c.hit).length
  const ms = cells.reduce((t, c) => t + (c.hit ? HIT_MS : MISS_MS), 0)
  return { cells, hits, misses: cells.length - hits, rate: cells.length ? hits / cells.length : 0, avg: cells.length ? ms / cells.length : 0 }
}

function Bar({ y, label, value, max, text, tone }: { y: number; label: string; value: number; max: number; text: string; tone: string }) {
  return (
    <g>
      <text x={60} y={y + 18} className="xv-label">
        {label}
      </text>
      <rect x={260} y={y} width={420} height={26} rx={4} className="xv-track" />
      <rect x={260} y={y} width={Math.max(2, (420 * value) / max)} height={26} rx={4} className={`xv-fill ${tone} xv-grow`} />
      <text x={700} y={y + 19} className="xv-label xv-strong">
        {text}
      </text>
    </g>
  )
}

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  const n = SHOWN[Math.min(step, SHOWN.length - 1)]
  const t = hitsAt(n)
  const firstNew = SHOWN[Math.max(0, Math.min(step, SHOWN.length - 1) - 1)]
  if (phone) return <div className="mobile-detail is-single-diagram" role="group" aria-label="Twelve reads, hits and misses">
    <ol className="cache-reads" aria-label="Requests in arrival order">
      {READS.map((read, index) => {
        const result = t.cells[index]
        const verdict = result ? result.hit ? 'Hit' : 'Miss' : 'Pending'
        return <li key={index} data-tone={result && (result.hit ? 'ok' : 'slow')}>
          <strong>{read}</strong>
          <span key={verdict} className={result && index >= firstNew ? 'diagram-reveal' : undefined}>{verdict}</span>
        </li>
      })}
    </ol>
    <dl className="cache-measures">
      <div><dt>Hit rate</dt><dd>{n ? `${Math.round(t.rate * 100)}%` : '—'}</dd></div>
      <div><dt>Time per read</dt><dd>{n ? `${t.avg.toFixed(1)} ms` : '—'}</dd></div>
      <div><dt>Database reads</dt><dd>{t.misses} of {n}</dd></div>
    </dl>
    <p>Hit · {HIT_MS} ms. Miss · {MISS_MS} ms.</p>
  </div>
  return (
    <svg viewBox="0 0 800 400" className="xv" role="img" aria-label="Twelve reads, hits and misses">
      <text x={60} y={50} className="xv-small">
        12 reads, in order (each square is one read)
      </text>
      {READS.map((r, i) => {
        const c = t.cells[i]
        return (
          <g key={i} className="xv-move" style={{ transform: `translate(${60 + i * 56}px, 66px)` }}>
            <rect width={48} height={48} rx={6} className={!c ? 'xv-slot' : c.hit ? 'xv-key is-hit' : 'xv-key is-miss'} />
            <text x={24} y={22} textAnchor="middle" className="xv-small">
              {r}
            </text>
            {c && (
              <text x={24} y={40} textAnchor="middle" className={c.hit ? 'xv-hit' : 'xv-miss'}>
                {c.hit ? 'hit' : 'miss'}
              </text>
            )}
          </g>
        )
      })}
      <Bar y={160} label="Hit rate" value={t.rate} max={1} text={`${Math.round(t.rate * 100)}%`} tone="is-ok" />
      <Bar y={210} label="Time per read" value={t.avg} max={MISS_MS} text={n ? `${t.avg.toFixed(1)} ms` : '-'} tone="is-slow" />
      <Bar y={260} label="Database reads" value={t.misses} max={12} text={`${t.misses} of ${n}`} tone="is-bad" />
      {step >= SHOWN.length - 1 && (
        <text x={400} y={370} textAnchor="middle" className="xv-small">
          At a 90% hit rate the average read takes about {(0.9 * HIT_MS + 0.1 * MISS_MS).toFixed(1)} ms; the database sees 1 read in 10
        </text>
      )}
      <text x={60} y={330} className="xv-small">
        a hit takes {HIT_MS} ms (memory) · a miss takes {MISS_MS} ms (the database)
      </text>
    </svg>
  )
}

export const HIT_RATE: Explainer = {
  kind: 'Tally',
  singleView: true,
  title: 'Twelve reads through a cache',
  steps: [
    'Hit rate is the share of reads the cache answers. Twelve reads of product pages are about to arrive; a hit takes 1 ms, a miss goes to the database and takes 50 ms.',
    'The first three reads are p1, p2, p3. The cache is cold, so all three miss: 0% hit rate, 50 ms a read, and the database does all the work.',
    'Three more: p1 and p2 come back and hit. p4 is new and misses. The hit rate climbs to 33% and the average read time drops.',
    'Three more: all three were asked for before, so all three hit. Popular items asked for again and again are what make a cache pay.',
    'After twelve reads the hit rate is 67%. The average read is far faster than 50 ms, and the database answered only 4 reads of 12.',
    'The hit rate decides both numbers that matter: how fast a read is on average, and how many reads still reach the database.',
  ],
  View,
}
