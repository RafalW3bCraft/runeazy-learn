import type { RoadState } from '../../lib/home'

/** The bar's I am menu, opened from here: it is where the level (and so the road) is changed. */
export function openLevelMenu() {
  const button = document.querySelector<HTMLButtonElement>('.bar .pick[aria-haspopup="menu"], .ph-top .pick[aria-haspopup="menu"]')
  button?.click()
  button?.focus()
}

/**
 * Your road (01): the level and its goal, one box per topic of the road (filled when done, half when started), how
 * many are done and the module it is in now. Change opens the level menu.
 */
export function RoadCard({ road, short }: { road: RoadState; short?: string }) {
  return (
    <section className="road-card" aria-label="The course">
      <div className="y-h">
        Your progress
        <span>
          {road.name}
          {!short && <span className="goal">: {road.goal}</span>}
        </span>
      </div>
      <div className="road-bar" role="img" aria-label={`${road.done} of ${road.total} topics done${road.started ? `, ${road.started} started` : ''}`}>
        {road.cells.map((c, i) => (
          <i key={i} className={c || undefined} />
        ))}
      </div>
      <p className="hint road-n">
        <b>
          {road.done} of {road.total}
        </b>{' '}
        done
        {short ? (
          ` · ${short}`
        ) : (
          <>
            {road.started ? `, ${road.started} started` : ''} · part {road.module.at} of {road.module.of}, {road.module.name}
          </>
        )}
      </p>
    </section>
  )
}
