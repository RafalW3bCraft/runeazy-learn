import { ArrowRight } from 'lucide-react'
import { landingCounts } from '../../lib/landing'
import { useStart } from './start'

/** The one Start: on a first visit the road's first topic; Continue for a visitor with a place saved. */
export function StartButton() {
  const { line, go } = useStart()
  return (
    <button type="button" className="btn is-l is-next" onClick={go}>
      <span>
        <small>{line.small}</small>
        <span className="t">{line.kind === 'continue' ? `Continue: ${line.large}` : line.large}</span>
      </span>
      <ArrowRight className="ic" aria-hidden />
    </button>
  )
}

/** The title block of the sheet: what is inside, counted from the lessons. */
export function TitleCounts() {
  const c = landingCounts()
  const cells: [number, string][] = [
    [c.topics, 'topics'],
    [c.ideas, 'ideas, played'],
    [c.examples, 'worked examples'],
    [c.experiments, 'experiments'],
    [c.real, 'real systems'],
    [c.quiz, 'quiz questions'],
  ]
  return (
    <div className="tb" aria-label="What is inside">
      {cells.map(([n, what]) => (
        <div key={what}>
          <b>{n.toLocaleString('en-GB')}</b>
          <span>{what}</span>
        </div>
      ))}
    </div>
  )
}
