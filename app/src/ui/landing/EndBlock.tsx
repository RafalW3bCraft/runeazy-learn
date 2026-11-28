import { List } from 'lucide-react'
import { landingCounts } from '../../lib/landing'
import { StartButton } from './Hero'
import { openContents } from './start'

/** The end of the landing (07): Start again, All topics, and a second title block of real counts. */
export function EndBlock() {
  const c = landingCounts()
  const cells: [number, string][] = [
    [c.parts, 'parts of a system'],
    [c.companies, 'companies'],
    [c.views, 'looks inside a part'],
    [c.levels, `levels, ${c.levels} roads`],
    [c.badges, 'badges'],
    [c.sheets, 'sheets: paper, blueprint'],
  ]
  return (
    <section className="end" aria-label="Start">
      <div className="end-l">
        <span className="kick lp-ink">Start</span>
        <h2>See it run. Then run it.</h2>
        <p className="h-lead lp-end-lead">Pick a level, open a topic, and press play. Nothing to install and no account: it runs in your browser, on a light sheet or a blueprint.</p>
        <div className="h-cta lp-end-cta">
          <StartButton />
          <button type="button" className="btn is-l" onClick={openContents}>
            <List className="ic" aria-hidden />
            All {c.topics} topics
          </button>
        </div>
      </div>
      <div className="tb">
        {cells.map(([n, what]) => (
          <div key={what}>
            <b>{n}</b>
            <span>{what}</span>
          </div>
        ))}
      </div>
    </section>
  )
}
