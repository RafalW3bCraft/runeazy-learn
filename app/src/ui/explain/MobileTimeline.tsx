import type { CSSProperties } from 'react'
import type { TimelineSpec } from '@runeazy/learn-content/lessons/explain/spec'
import { timelineAt } from './state'

/** A narrow time axis with a readable event list instead of labels squeezed into the plotted marks. */
export function MobileTimeline({ spec, step }: { spec: TimelineSpec; step: number }) {
  const { from, to, unit, lanes, cursorLabel = 'Time' } = spec.setup
  const { now, events } = timelineAt(spec, step)
  const percent = (time: number) => (time - from) / (to - from) * 100
  const latest = events.filter(event => event.fresh)
  const earlier = events.filter(event => !event.fresh)
  const laneNames = new Map(lanes.map(lane => [lane.id, lane.label]))
  const row = (event: typeof events[number], index: number) => <li key={index} className={event.fresh ? 'diagram-reveal' : undefined} data-tone={event.tone}>
    <span>{laneNames.get(event.lane)} · {event.at}{event.to !== undefined && `–${event.to}`} {unit}</span>
    <strong>{event.label}</strong>
  </li>
  return <>
    {now !== undefined && <p className="mini-time-current">{cursorLabel} <strong>{now} {unit}</strong></p>}
    <div className="mini-time" aria-hidden="true">
      {lanes.map(lane => <div className="mini-time-lane" key={lane.id}>
        <span>{lane.label}</span>
        <div className="mini-time-track">
          {events.map((event, index) => {
            if (event.lane !== lane.id) return null
            const left = percent(event.at)
            const geometry = { '--start': `${left}%`, '--span': event.to === undefined ? undefined : `${percent(event.to) - left}%` } as CSSProperties
            return <i key={index} className={`mini-time-event${event.fresh ? ' diagram-reveal' : ''}`} style={geometry}
              data-tone={event.tone} data-point={event.to === undefined} />
          })}
          {now !== undefined && <i className="mini-time-cursor" style={{ left: `${percent(now)}%` }} />}
        </div>
      </div>)}
      <div className="mini-time-range"><span>{from} {unit}</span><span>{to} {unit}</span></div>
    </div>
    {events.length > 0 && <ol className="message-rows mini-time-events"
      aria-label={latest.length ? 'Events in this step' : 'Timeline events'}>{(latest.length ? latest : events).map(row)}</ol>}
    {latest.length > 0 && earlier.length > 0 && <>
      <h3 className="diagram-earlier-title">Earlier events</h3>
      <ol className="message-rows mini-time-events" aria-label="Earlier events">{earlier.map(row)}</ol>
    </>}
  </>
}
