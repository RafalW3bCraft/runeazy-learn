import { useMemo, useState } from 'react'
import { COURSE, PARTS } from '../../lib/course'
import { companyColumns } from '../../lib/home'
import { companies } from '../../lib/realWorld'
import { CompanyBlock, SystemRow } from './CompanyBlock'
import { DistrictBlock, type RowMarks } from './DistrictBlock'
import { moveByKeys, RowCursor } from './TopicRow'
import { useHome } from './useHome'
import { useBrowse, useHomeView } from './useHomeView'

import MapView from './MapView'

/** The ten parts in three columns, as a request meets them; the Whole systems band goes across under them (01). */
const COLUMNS = [
  ['web', 'edge', 'door'],
  ['servers', 'cache', 'data'],
  ['queues', 'agree', 'run'],
]

/**
 * The contents (01, 16): all 48 topics in place order under their ten parts, or the 48 real systems by company; or
 * the map. One row is where you are; the keyboard moves through the rows.
 */
export function Contents({ phone }: { phone?: boolean }) {
  const browse = useBrowse()
  const map = useHomeView((s) => s.map)
  const home = useHome()
  // No row is marked as on a road: the app has no levels, so every topic is simply part of the course.
  const marks: RowMarks = { progress: home.progress, road: [], here: home.cont?.id, start: home.start?.id }
  const [cursor, setCursor] = useState<string | undefined>(undefined)
  const first = home.cont?.id ?? home.start?.id ?? COURSE[0].id
  const nav = useMemo(() => ({ cursor: cursor ?? first, setCursor }), [cursor, first])

  // The Map is the desk's: the phone keeps the List.
  if (map && !phone) return <MapView real={browse === 'company'} />

  const { done, started } = home.counts
  const tally = done + started ? `: ${done} done${started ? `, ${started} started` : ''}` : ''
  return (
    <RowCursor.Provider value={nav}>
      <div className="c-keys" role="presentation" onKeyDown={(e) => moveByKeys(e, setCursor)}>
        {browse === 'company' ? (
          <ByCompany marks={marks} phone={phone} />
        ) : (
          <>
            <div className="c-top" hidden={phone}>
              <h1>All {COURSE.length} topics</h1>
              <span className="hint">In the order a request meets them, from the browser to the whole system{tally}</span>
            </div>
            {COLUMNS.map((col) => (
              <div key={col[0]} className="c-col">
                {col.map((id) => {
                  const part = PARTS.find((p) => p.id === id)!
                  return <DistrictBlock key={id} name={part.name} about={part.about} items={part.items} marks={marks} />
                })}
              </div>
            ))}
            {PARTS.filter((p) => !COLUMNS.flat().includes(p.id)).map((part) => (
              <div key={part.id} className="c-wide">
                <DistrictBlock name={part.name} about={part.about} items={part.items} marks={marks} />
              </div>
            ))}
          </>
        )}
      </div>
    </RowCursor.Provider>
  )
}

/** By company (16): 48 real systems at 24 companies, the ones with most systems first, then one system each. */
function ByCompany({ marks, phone }: { marks: RowMarks; phone?: boolean }) {
  const blocks = useMemo(() => companyColumns(companies().map((c) => ({ name: c.name, ids: c.topics }))), [])
  const all = companies()
  const systems = all.reduce((n, c) => n + c.topics.length, 0)
  return (
    <>
      <div className="c-top" hidden={phone}>
        <h1>{systems} real systems</h1>
        <span className="hint">{all.length} companies, the ones with the most systems first. A system opens its topic&#39;s Real system step.</span>
      </div>
      {blocks.columns.map((col, i) => (
        <div key={i} className="c-col">
          {col.map((c) => (
            <CompanyBlock key={c.name} company={c} marks={marks} />
          ))}
        </div>
      ))}
      <div className="c-wide co-wide">
        <section className="c-d" aria-label="One system each">
          <div className="c-dh">
            <b>One system each</b>
            <i>{blocks.singles.length}</i>
          </div>
          <div className="co-singles">
            {blocks.singles.map((c) => (
              <SystemRow key={c.name} id={c.ids[0]} marks={marks} single={c.name} />
            ))}
          </div>
        </section>
      </div>
    </>
  )
}
