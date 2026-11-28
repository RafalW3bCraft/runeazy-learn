import { Fragment } from 'react'

const COLS = 8
const ROWS = ['A', 'B', 'C', 'D']
const across = (f: number) => `calc(20px + (100% - 40px) * ${f.toFixed(4)})`

/** The drawing sheet's zone marks (07): 1 to 8 along the top and the foot, A to D down both sides, and the ticks between. */
export function ZoneMarks() {
  return (
    <div className="lp-zones" aria-hidden>
      {Array.from({ length: COLS }, (_, i) => (
        <Fragment key={`c${i}`}>
          <span className="zm" style={{ left: across((i + 0.5) / COLS), top: 10 }}>
            {i + 1}
          </span>
          <span className="zm" style={{ left: across((i + 0.5) / COLS), top: 'calc(100% - 10px)' }}>
            {i + 1}
          </span>
          {i > 0 && (
            <>
              <i className="zk" style={{ left: across(i / COLS), top: 0, width: 1, height: 20 }} />
              <i className="zk" style={{ left: across(i / COLS), bottom: 0, width: 1, height: 20 }} />
            </>
          )}
        </Fragment>
      ))}
      {ROWS.map((r, i) => (
        <Fragment key={r}>
          <span className="zm" style={{ left: 10, top: across((i + 0.5) / ROWS.length) }}>
            {r}
          </span>
          <span className="zm" style={{ left: 'calc(100% - 10px)', top: across((i + 0.5) / ROWS.length) }}>
            {r}
          </span>
          {i > 0 && (
            <>
              <i className="zk" style={{ top: across(i / ROWS.length), left: 0, height: 1, width: 20 }} />
              <i className="zk" style={{ top: across(i / ROWS.length), right: 0, height: 1, width: 20 }} />
            </>
          )}
        </Fragment>
      ))}
    </div>
  )
}
