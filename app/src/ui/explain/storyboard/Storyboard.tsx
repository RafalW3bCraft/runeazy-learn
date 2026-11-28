import { ArrowRight, FlaskConical, RotateCcw, RotateCw } from 'lucide-react'
import { useId, useState } from 'react'
import { MotionToken } from '../MotionToken'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { connection, partPoint, storyAt, type StoryboardSpec } from '@runeazy/learn-content/lessons/explain/storyboardModel'
import { Part } from './Part'
import { Backdrop, mapPoint } from './Surfaces'
import { useBoardTurn } from './useBoardTurn'

export function Storyboard({ spec, step }: { spec: StoryboardSpec; step: number }) {
  const { surface, parts, links = [], comparison } = spec.setup
  const compact = useIsPhone()
  const [compare, setCompare] = useState(false)
  const { angle: turn, rotate, target } = useBoardTurn()
  const marker = useId()
  const description = useId()
  const beat = storyAt(spec, step, compare)
  const moves = beat.moves ?? []
  const active = new Set([...(beat.focus ?? []), ...moves.flatMap(({ from, to }) => [from, to])])
  const board = surface === 'board' && !compact
  const points = new Map(parts.map(part => [part.id, partPoint(part, surface, compact, turn)]))
  const labelOf = (id: string) => parts.find(part => part.id === id)?.label ?? id
  const route = (from: string, to: string, bend = 0) => {
    const a = points.get(from)
    const b = points.get(to)
    if (!a || !b) return ''
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
    const radius = Math.min((board ? 53 : 42) / Math.abs(Math.cos(angle)), (board ? 38 : 34) / Math.abs(Math.sin(angle)))
    return connection(a, b, radius, radius, bend)
  }
  const arranged = board ? [...parts].sort((a, b) => points.get(a.id)![1] - points.get(b.id)![1]) : parts

  return <section className="visual-story" aria-label="Interactive visualization">
    <div className="vs-stage">
      <div className="vs-shot" aria-live="polite">
        <h2>{beat.title}</h2>
        {beat.result && <p><span>{beat.result.label}</span> <strong>{beat.result.value}</strong></p>}
      </div>
      <svg viewBox={compact ? '0 0 400 388' : '0 0 900 440'} className="vs-drawing" role="img" aria-label="Diagram parts" aria-describedby={description} data-surface={surface} data-angle={board ? turn : undefined}>
        <desc id={description}>{parts.map(part => {
          const state = beat.states?.[part.id]?.text
          return state ? `${part.label}, ${state}` : part.label
        }).join('. ')}</desc>
        <defs>
          <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0 1 9 5 0 9Z" className="vs-arrow" />
          </marker>
        </defs>
        <Backdrop surface={surface} compact={compact} turn={turn} />
        {parts.map(part => {
          if (!part.mapAt) return null
          const [x, y] = mapPoint(part.mapAt, compact)
          const [a, b] = points.get(part.id)!
          return <g key={part.id}><line x1={x} y1={y} x2={a} y2={b} className="vs-map-leader" />
            <circle cx={x} cy={y} r="4" className="vs-address" /></g>
        })}
        {links.map(([from, to]) => <path key={`${from}-${to}`} d={route(from, to)} className="vs-link" />)}
        {moves.map((move, i) => {
          const paired = moves.some(m => m.from === move.to && m.to === move.from)
          const path = route(move.from, move.to, paired ? 24 : surface === 'world' ? -52 : 0)
          return <g key={`${step}:${compare}:${i}`} data-tone={move.tone ?? 'now'} className="vs-movement">
            <path d={path} markerEnd={`url(#${marker})`} className="vs-route" />
            <MotionToken path={path} delay={i * 1.06} packet />
          </g>
        })}
        {arranged.map(part => <Part key={part.id} part={part} point={points.get(part.id)!} turn={turn}
          elevated={board} active={active.has(part.id)} state={beat.states?.[part.id]} />)}
      </svg>
      {moves.length > 0 && <ol className="vs-events" aria-label="Events in this step">
        {moves.map((move, i) => <li key={i} data-tone={move.tone ?? 'now'}>
          <strong>{move.label}</strong>
          <span>{labelOf(move.from)} <ArrowRight aria-label="to" /> {labelOf(move.to)}</span>
        </li>)}
      </ol>}
    </div>
    {comparison?.step === step + 1 && <button type="button" className="vs-compare" aria-pressed={compare}
      onClick={() => setCompare(value => !value)}>
      <FlaskConical aria-hidden /> {comparison.action}
    </button>}
    {surface === 'board' && <details className="vs-hardware">
      <summary>Explore hardware</summary>
      {board && <div className="vs-orbit" role="group" aria-label="Rotate circuit board">
        <button className="btn is-s" type="button" aria-label="Rotate board left" disabled={target <= -24}
          onClick={() => rotate(-12)}><RotateCcw aria-hidden /></button>
        <button className="btn is-s" type="button" aria-label="Rotate board right" disabled={target >= 24}
          onClick={() => rotate(12)}><RotateCw aria-hidden /></button>
      </div>}
      <dl>{parts.map(part => <div key={part.id}>
        <dt>{part.label}</dt><dd>{part.detail}</dd>
      </div>)}</dl>
    </details>}
  </section>
}
