import { COURSE, DISTRICTS } from '../../lib/course'
import { DetailHead } from './DetailHead'
import { Plate } from './Picture'
import map from './pictures/light-map.png'

/** Small numbers in words, as a title says them. */
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

/** Where each part of a system is written on the map picture, in its units (the picture is the home's own map). */
const PLACES: Record<string, { x: number; y: number; w: number }> = {
  web: { x: 202, y: 95, w: 279 },
  edge: { x: 519, y: 108, w: 150 },
  door: { x: 665, y: 108, w: 279 },
  queues: { x: 158, y: 247, w: 279 },
  cache: { x: 476, y: 284, w: 150 },
  servers: { x: 621, y: 235, w: 366 },
  agree: { x: 231, y: 378, w: 280 },
  data: { x: 549, y: 378, w: 365 },
  run: { x: 145, y: 546, w: 280 },
  whole: { x: 463, y: 546, w: 538 },
}

/** Detail D, the catalogue (07): every topic where it sits in one system; the ten parts on the map and in a list. */
export function DetailD() {
  const parts = DISTRICTS.map((d) => ({ ...d, items: COURSE.filter((t) => t.module === d.name) }))
  return (
    <section className="det" aria-label="Detail D">
      <DetailHead letter="D" kicker="The catalogue" title={`${COURSE.length} topics. One system, ${WORDS[DISTRICTS.length] ?? DISTRICTS.length} parts.`}>
        <p>Every topic sits where it belongs in one big system, from the browser to the database. Browse by part, by company or by level; every topic opens two ways, Understand and Practise.</p>
      </DetailHead>
      <div className="det-box lp-det-d">
        <Plate src={map} s={0.9} px={-118} py={8} height={560} cw={1140} ch={720} className="is-map" label="The map of the ten parts of a system">
          {parts.map((d) =>
            PLACES[d.id] ? (
              <div key={d.id} className="d-name" style={{ '--x': PLACES[d.id].x, '--y': PLACES[d.id].y, maxWidth: `calc(${PLACES[d.id].w} * var(--s, 1) * 1px)` } as React.CSSProperties}>
                <b>{d.name}</b>
              </div>
            ) : null,
          )}
        </Plate>
        <div className="col-r">
          <div className="reg">
            {parts.map((d) => (
              <div key={d.id} className="reg-d">
                <h3>
                  {d.name}
                  <span className="num">
                    {d.items[0]?.number} to {d.items.at(-1)?.number}
                  </span>
                </h3>
                <p>{d.items.map((t) => `${t.number}. ${t.title}`).join(', ')}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
