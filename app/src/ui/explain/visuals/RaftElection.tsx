import type { Explainer } from '../types'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'

const IDS = ['S1', 'S2', 'S3', 'S4', 'S5']
const CX = 300
const CY = 210
const R = 140
const at = (i: number) => {
  const a = ((i * 72 - 90) * Math.PI) / 180
  return { x: CX + R * Math.cos(a), y: CY + R * Math.sin(a) }
}
/** Each follower's random election timeout, as a share left after the leader went quiet (S3 runs out first). */
const LEFT_AFTER_WAIT = { S2: 0.45, S3: 0, S4: 0.6, S5: 0.3 } as Record<string, number>

type Role = 'leader' | 'follower' | 'candidate' | 'down'

interface Frame {
  role: Record<string, Role>
  term: Record<string, number>
  /** Share of each follower's election timeout still to run (1 full, 0 out). */
  timer: Record<string, number>
  votes: string[]
  /** Arrows this step: from, to, what. */
  arrows: { from: string; to: string; what: string }[]
}

export function raftFrame(step: number): Frame {
  const role: Record<string, Role> = { S1: 'leader', S2: 'follower', S3: 'follower', S4: 'follower', S5: 'follower' }
  const term: Record<string, number> = { S1: 1, S2: 1, S3: 1, S4: 1, S5: 1 }
  const timer: Record<string, number> = { S2: 1, S3: 1, S4: 1, S5: 1 }
  let votes: string[] = []
  let arrows: Frame['arrows'] = []
  if (step === 0) arrows = ['S2', 'S3', 'S4', 'S5'].map((to) => ({ from: 'S1', to, what: 'heartbeat' }))
  if (step >= 1) role.S1 = 'down'
  if (step === 2) Object.assign(timer, LEFT_AFTER_WAIT)
  if (step >= 3) {
    Object.assign(timer, LEFT_AFTER_WAIT)
    role.S3 = 'candidate'
    term.S3 = 2
    votes = ['S3']
  }
  if (step === 4) arrows = ['S1', 'S2', 'S4', 'S5'].map((to) => ({ from: 'S3', to, what: 'RequestVote, term 2' }))
  if (step >= 5) {
    term.S2 = 2
    term.S4 = 2
    votes = ['S3', 'S2', 'S4']
  }
  if (step === 5) arrows = [{ from: 'S2', to: 'S3', what: 'yes' }, { from: 'S4', to: 'S3', what: 'yes' }]
  if (step >= 6) {
    role.S3 = 'leader'
    term.S5 = 2
    Object.assign(timer, { S2: 1, S4: 1, S5: 1 })
    delete timer.S3
    arrows = ['S2', 'S4', 'S5'].map((to) => ({ from: 'S3', to, what: 'heartbeat' }))
  }
  return { role, term, timer, votes, arrows }
}

function Arrow({ from, to, what, label }: { from: string; to: string; what: string; label: boolean }) {
  const a = at(IDS.indexOf(from))
  const b = at(IDS.indexOf(to))
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len = Math.hypot(dx, dy)
  const ux = dx / len
  const uy = dy / len
  const x1 = a.x + ux * 40
  const y1 = a.y + uy * 40
  const x2 = b.x - ux * 44
  const y2 = b.y - uy * 44
  return (
    <g className="xv-pop">
      <line x1={x1} y1={y1} x2={x2} y2={y2} className={what === 'yes' ? 'xv-msg is-ok' : 'xv-msg'} markerEnd="url(#xv-mhead)" />
      {label && what !== 'heartbeat' && (
        <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" className="xv-small xv-tag">
          {what}
        </text>
      )}
    </g>
  )
}

function View({ step }: { step: number }) {
  const phone = useIsPhone()
  const f = raftFrame(step)
  const drawing = (
    <svg viewBox={phone ? '103 25 394 356' : '0 0 800 400'} className="xv" role="img" aria-label="Five Raft nodes electing a leader">
      {f.arrows.map((a, i) => (
        <Arrow key={`${step}-${i}`} {...a} label={!phone} />
      ))}
      {IDS.map((id, i) => {
        const p = at(i)
        const role = f.role[id]
        const left = f.timer[id]
        const circ = 2 * Math.PI * 40
        return (
          <g key={id}>
            {left !== undefined && role !== 'down' && (
              <circle cx={p.x} cy={p.y} r={40} className="xv-timer" style={{ strokeDasharray: `${circ * left} ${circ}` }} transform={`rotate(-90 ${p.x} ${p.y})`} />
            )}
            <circle cx={p.x} cy={p.y} r={32} className={`xv-raft is-${role}`} />
            <text x={p.x} y={p.y + 2} textAnchor="middle" className="xv-label xv-strong">
              {role === 'down' ? '✕' : id}
            </text>
            <text x={p.x} y={p.y + 18} textAnchor="middle" className="xv-small">
              {role === 'down' ? id : `term ${f.term[id]}`}
            </text>
            {!phone && f.votes.includes(id) && (
              <text x={p.x + 30} y={p.y - 30} className="xv-hit xv-pop">
                ✓ vote
              </text>
            )}
          </g>
        )
      })}
      {/* The key, at the right */}
      {!phone && <g>
        {(
          [
            ['leader', 'Leader'],
            ['follower', 'Follower'],
            ['candidate', 'Candidate'],
            ['down', 'Down'],
          ] as const
        ).map(([r, label], i) => (
          <g key={r}>
            <circle cx={540} cy={110 + i * 34} r={11} className={`xv-raft is-${r}`} />
            <text x={560} y={115 + i * 34} className="xv-label">
              {label}
            </text>
          </g>
        ))}
        <circle cx={540} cy={250} r={11} className="xv-timer is-key" />
        <text x={560} y={255} className="xv-label">
          Timer left
        </text>
        <text x={520} y={310} className="xv-label xv-strong">
          S3 votes: {f.votes.length} of 5{f.votes.length >= 3 ? ' ✓' : ''}
        </text>
      </g>}
      <defs>
        <marker id="xv-mhead" viewBox="0 0 10 10" refX={8} refY={5} markerWidth={7} markerHeight={7} orient="auto">
          <path d="M0 0 L10 5 L0 10 z" className="xv-headfill" />
        </marker>
      </defs>
    </svg>
  )
  if (!phone) return drawing
  return <div className="mobile-detail is-single-diagram" role="group" aria-label="Raft election status">
    {drawing}
    <p><strong>S3 votes: {f.votes.length} of 5</strong>{f.votes.length > 0 && ` · ${f.votes.join(', ')}`}</p>
    <ul className="diagram-actors" aria-label="Node roles">
      {IDS.map(id => <li key={id} data-tone={{ leader: 'ok', candidate: 'now', down: 'bad', follower: undefined }[f.role[id]]}>
        {id} · {f.role[id]}
      </li>)}
    </ul>
    {f.arrows.length > 0 && <ol className="message-rows" aria-label="Messages this step">
      {f.arrows.map(({ from, to, what }) => <li key={`${from}-${to}`} className="diagram-reveal">
        <span>{from} → {to}</span><strong>{what === 'yes' ? 'Vote granted' : what}</strong>
      </li>)}
    </ol>}
  </div>
}

export const RAFT_ELECTION: Explainer = {
  kind: 'Nodes',
  singleView: true,
  title: 'Five nodes elect a new leader',
  steps: [
    'Five nodes, term 1. S1 is the leader and sends heartbeats. Each heartbeat resets a follower’s election timer, the ring around it.',
    'S1 crashes. The heartbeats stop, and every follower’s timer starts to run down.',
    'Each follower picked its timeout at random, so the timers run out at different moments. S3’s is about to run out first.',
    'S3’s timer runs out. It becomes a candidate, moves to term 2 and votes for itself: 1 vote of 5.',
    'S3 sends RequestVote for term 2 to every other node. S1 is down and never answers.',
    'S2 and S4 have not voted in term 2 and S3’s log is as up to date as theirs, so both vote yes. With its own vote, S3 has 3 of 5: a majority.',
    'S3 is the leader of term 2 and starts sending heartbeats. S5 resets its timer before it becomes a candidate. Randomized timeouts reduce the chance of candidates splitting the vote.',
  ],
  View,
}
