import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

const NODES = ['S1', 'S2', 'S3', 'S4', 'S5']
const OLD = ['x=1', 'y=2', 'x=3']
const NEW = 'x=7'
const INDEXES = [1, 2, 3, 4]

interface Frame {
  /** Entries each node holds. */
  logs: Record<string, string[]>
  /** Entries up to this index (from 1) are committed. */
  commit: number
  down: string[]
  sending: string[]
  ok: boolean
}

export function logFrame(step: number): Frame {
  const logs: Record<string, string[]> = Object.fromEntries(NODES.map((n) => [n, [...OLD]]))
  let commit = 3
  let down: string[] = ['S5']
  let sending: string[] = []
  let ok = false
  if (step >= 1) logs.S1 = [...OLD, NEW]
  if (step === 2) sending = ['S2', 'S3', 'S4', 'S5']
  if (step >= 2) {
    logs.S2 = [...OLD, NEW]
    logs.S3 = [...OLD, NEW]
  }
  if (step >= 3) {
    commit = 4
    ok = true
  }
  if (step >= 4) {
    logs.S4 = [...OLD, NEW]
    down = []
    logs.S5 = [...OLD, NEW]
  }
  if (step === 4) sending = ['S4', 'S5']
  return { logs, commit, down, sending, ok }
}

const X0 = 170
const W = 92
const ROW = 58
const Y0 = 76

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  const f = logFrame(step)
  const have = NODES.filter((n) => f.logs[n].length === INDEXES.length).length
  if (phone) return <div className="mobile-detail is-single-diagram" role="group" aria-label="Five Raft logs">
    <div className="comparison-table is-progressive">
      <table aria-label="Log entries by node">
        <thead><tr><th scope="col">Node</th>{INDEXES.map(index => <th scope="col" key={index}>{index}</th>)}</tr></thead>
        <tbody>{NODES.map(node => {
          const unavailable = f.down.includes(node)
          return <tr key={node}>
            <th scope="row">{node}{unavailable && ' · down'}</th>
            {INDEXES.map(index => {
              const value = f.logs[node][index - 1]
              const tone = unavailable ? 'off' : index <= f.commit ? 'ok' : 'now'
              return <td key={index} data-tone={value ? tone : undefined}>
                {value ? <span key={value} className="diagram-reveal">{value}</span> : '—'}
              </td>
            })}
          </tr>
        })}</tbody>
      </table>
      <p>Commit index <strong>{f.commit}</strong> · x=7 on <strong>{have} of 5</strong></p>
      {f.sending.length > 0 && <p className="diagram-reveal">AppendEntries → {f.sending.join(', ')}</p>}
      {f.ok && <p data-tone="ok">Client acknowledged</p>}
    </div>
  </div>
  return (
    <svg viewBox="0 0 800 400" className="xv" role="img" aria-label="Five Raft logs, one new entry">
      {INDEXES.map((i) => (
        <text key={i} x={X0 + (i - 1) * W + 40} y={Y0 - 18} textAnchor="middle" className="xv-small">
          index {i}
        </text>
      ))}
      {/* The commit line */}
      <line x1={X0 + f.commit * W - 6} y1={Y0 - 8} x2={X0 + f.commit * W - 6} y2={Y0 + ROW * 5 - 4} className="xv-commit xv-move" />
      <text x={X0 + f.commit * W - 10} y={Y0 + ROW * 5 + 14} textAnchor="end" className="xv-hit">
        committed up to here
      </text>
      {NODES.map((n, r) => {
        const y = Y0 + r * ROW
        const isDown = f.down.includes(n)
        return (
          <g key={n}>
            <text x={60} y={y + 30} className="xv-label xv-strong">
              {n}
            </text>
            <text x={60} y={y + 46} className="xv-small">
              {n === 'S1' ? 'leader' : isDown ? 'down' : 'follower'}
            </text>
            {f.sending.includes(n) && (
              <text x={X0 + 4 * W + 20} y={y + 36} className="xv-small xv-pop">
                ← AppendEntries
              </text>
            )}
            {f.logs[n].map((e, i) => (
              <g key={i} className="xv-pop">
                <rect x={X0 + i * W} y={y} width={80} height={46} rx={6} className={isDown ? 'xv-entry is-down' : i < f.commit ? 'xv-entry is-done' : 'xv-entry is-new'} />
                <text x={X0 + i * W + 40} y={y + 28} textAnchor="middle" className={i < f.commit && !isDown ? 'xv-label xv-on' : 'xv-label'}>
                  {e}
                </text>
              </g>
            ))}
          </g>
        )
      })}
      <text x={X0 + 4 * W + 20} y={Y0 - 18} className="xv-small xv-strong">
        x=7 is on {have} of 5{have >= 3 ? ': a majority' : ''}
      </text>
      {f.ok && (
        <text x={X0 + 4 * W + 20} y={Y0 + ROW * 5 + 14} className="xv-hit xv-pop">
          client told OK
        </text>
      )}
    </svg>
  )
}

export const RAFT_LOG: Explainer = {
  kind: 'Logs',
  singleView: true,
  title: 'One write, from the leader to a majority',
  steps: [
    'Each node keeps a log: numbered entries, applied in order. All five agree on entries 1 to 3, and those are committed (filled in). S5 is down for the moment.',
    'A client asks the leader, S1, to set x=7. S1 adds it to its own log at index 4. It is not committed yet (outlined): only the leader has it.',
    'S1 sends AppendEntries to every follower: the new entry, plus the index and term of the entry before it, so each follower can check its log matches. S2 and S3 store it. S4 is slow, and S5 is down.',
    'This is a current-term entry and 3 of 5 nodes have stored it. The leader commits and applies it before replying OK. Overlapping majorities and Raft’s voting rule protect committed entries.',
    'Later S4 catches up and S5 comes back. They receive and apply the entries they missed. The leader already committed this write without waiting for them.',
  ],
  View,
}
