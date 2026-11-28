import type { ReactNode } from 'react'
import { MobileTimeline } from './MobileTimeline'
import { markText, markTone, type ExplainSpec, type Tone, type TreeNode } from '@runeazy/learn-content/lessons/explain/spec'
import { barsAt, gridAt, nodesAt, sequenceAt, slotsAt, timelineAt, treeAt } from './state'

const tones: Record<Tone, string> = { now: 'Current', ok: 'OK', slow: 'Slow path', bad: 'Failed', off: 'Inactive', work: 'Background', plain: '' }

function Earlier({ items, label }: { items: ReactNode[]; label: string }) {
  return items.length > 0 && <details className="diagram-history">
    <summary>{label} ({items.length})</summary>
    <ol className="message-rows">{items}</ol>
  </details>
}

function Branch({ node }: { node: TreeNode }) {
  return <li><b data-tone={node.tone}>{node.label}</b>{node.children?.length ? <ul>{node.children.map((child, i) => <Branch key={i} node={child} />)}</ul> : null}</li>
}

export function MobileDetail({ spec, step, singleView = false }: { spec: ExplainSpec; step: number; singleView?: boolean }) {
  let body
  switch (spec.kind) {
    case 'sequence': {
      const { msgs, mark, note } = sequenceAt(spec, step)
      const label = (id: string) => spec.setup.actors.find((actor) => actor.id === id)!.label
      const latest = msgs.filter(m => m.fresh)
      const earlier = msgs.filter(m => !m.fresh)
      const current = singleView && !latest.length ? earlier : latest
      const row = (m: typeof msgs[number], i: number) => <li key={i} className={singleView && m.fresh ? 'diagram-reveal' : undefined} data-tone={m.tone}>
        <span>{label(m.from)} <span aria-label="to">→</span> {label(m.to)}</span><strong>{m.label}</strong>
      </li>
      body = <>
        <ul className="diagram-actors" aria-label="Participants">{spec.setup.actors.map(a => <li key={a.id} data-tone={mark[a.id]}>{a.label}</li>)}</ul>
        {current.length > 0 && <ol className="message-rows" aria-label={latest.length ? 'Messages in this step' : 'Messages so far'}>
          {current.map((message, i) => row(message, latest.length ? earlier.length + i : i))}
        </ol>}
        {note && <p>{label(note.at)} · {note.text}</p>}
        {singleView ? latest.length > 0 && earlier.length > 0 && <>
          <h3 className="diagram-earlier-title">Earlier messages</h3>
          <ol className="message-rows" aria-label="Earlier messages">{earlier.map(row)}</ol>
        </> : <Earlier items={earlier.map(row)} label="Earlier messages" />}
      </>
      break
    }
    case 'nodes': {
      const { state, badge, arrows } = nodesAt(spec, step)
      const label = (id: string) => spec.setup.nodes.find(n => n.id === id)!.label
      body = <>
        <ul className="diagram-actors" aria-label="Nodes">{spec.setup.nodes.map(n =>
          <li key={n.id} data-tone={state[n.id]}>{n.label}{badge[n.id] && <b> · {badge[n.id]}</b>}{state[n.id] && state[n.id] !== 'plain' && <> · {tones[state[n.id]]}</>}</li>
        )}</ul>
        <ol className="message-rows" aria-label="Messages in this step">{arrows.map((a, i) =>
          <li key={i} className={singleView ? 'diagram-reveal' : undefined} data-tone={a.tone}><span>{label(a.from)} → {label(a.to)}</span>{a.label && <strong>{a.label}</strong>}</li>
        )}</ol>
        {Boolean(spec.setup.links?.length) && (singleView
          ? <ul className="diagram-connections" aria-label="Connections">{spec.setup.links?.map(([a, b], i) => <li key={i}>{label(a)} ↔ {label(b)}</li>)}</ul>
          : <details className="diagram-history"><summary>Connections</summary><ul>{spec.setup.links?.map(([a, b], i) => <li key={i}>{label(a)} ↔ {label(b)}</li>)}</ul></details>)}
      </>
      break
    }
    case 'slots': {
      const { rows, event, unavailable } = slotsAt(spec, step)
      const previous = singleView && step > 0 ? slotsAt(spec, step - 1).rows : {}
      body = <>
        {event && <p data-tone={markTone(event)}>{markText(event)}</p>}
        {spec.setup.rows.map(row => <section className="slot-detail" key={row.id} data-unavailable={unavailable.includes(row.id) || undefined}>
          <h3>{row.label}{unavailable.includes(row.id) && <span> · Unavailable</span>}</h3><ol aria-label={row.label}>{Array.from({ length: row.size }, (_, i) => {
            const item = rows[row.id]?.[i]
            const value = item ? markText(item) : '—'
            const before = previous[row.id]?.[i]
            const moved = singleView && item !== undefined && (before === undefined || value !== markText(before))
            return <li key={i} data-tone={item && markTone(item)}>
              {moved ? <span key={value} className="diagram-reveal">{value}</span> : value}
            </li>
          })}</ol>
        </section>)}
      </>
      break
    }
    case 'grid': {
      const { cells, note } = gridAt(spec, step)
      body = <><table><thead><tr><th scope="col">{spec.setup.rowHeading ?? 'Item'}</th>{spec.setup.cols.map((col) => <th key={col} scope="col">{col}</th>)}</tr></thead>
        <tbody>{cells.map((row, i) => <tr key={i}><th scope="row">{spec.setup.rows[i]}</th>
          {row.map((cell, j) => <td key={j} data-tone={markTone(cell)}>{markText(cell) || '—'}</td>)}</tr>)}</tbody></table>{note && <p>{note}</p>}</>
      break
    }
    case 'timeline': {
      if (singleView) {
        body = <MobileTimeline spec={spec} step={step} />
        break
      }
      const { now, events } = timelineAt(spec, step)
      const latest = events.filter(e => e.fresh)
      const row = (e: typeof events[number], i: number) => <li key={i} data-tone={e.tone}>
        <span>{spec.setup.lanes.find((l) => l.id === e.lane)?.label} · {e.at}{e.to !== undefined && `–${e.to}`} {spec.setup.unit}</span>
        <strong>{e.label}</strong></li>
      body = <>
        <b>{now === undefined ? `${spec.setup.from}–${spec.setup.to}` : `Time ${now}`} {spec.setup.unit}</b>
        <ol className="message-rows" aria-label={latest.length ? 'Events in this step' : 'Timeline events'}>{(latest.length ? latest : events).map(row)}</ol>
        {latest.length > 0 && <Earlier items={events.filter(e => !e.fresh).map(row)} label="Earlier events" />}
      </>
      break
    }
    case 'tree': {
      const { tree, note } = treeAt(spec, step)
      body = <>{tree && <ul className="dns-branches"><Branch node={tree} /></ul>}{note && <p>{note}</p>}</>
      break
    }
    case 'bars': {
      const { values, tones, note } = barsAt(spec, step)
      body = <>{spec.setup.bars.map(bar => {
        const value = values[bar.id] ?? 0
        return <div className="mobile-measure" key={bar.id}>
          <span>{bar.label} <b key={value} className={singleView ? 'diagram-reveal' : undefined}
            data-tone={singleView ? tones[bar.id] : undefined}>{value} {bar.unit}</b></span>
          <meter aria-label={bar.label} value={value} max={bar.max} />
        </div>
      })}{note && <p>{note}</p>}</>
      break
    }
    default: return null
  }
  return <div className={singleView ? 'mobile-detail is-single-diagram' : 'mobile-detail'} role="group" aria-label={spec.title}>{body}</div>
}
