import { useState } from 'react'
import { ArrowRight, CornerDownRight, GitBranch } from 'lucide-react'
import { Playback } from './Playback'
import './examples.css'

const spans = [
  { id: 'gateway', label: 'Gateway', parent: 'Incoming request', start: 0, duration: 1610, detail: 'The gateway records the entire request. Its 1.61 seconds include the time spent in every downstream service.' },
  { id: 'cart', label: 'Cart', parent: 'Gateway', start: 4, duration: 1600, detail: 'Cart asks Pricing and Stock for data at the same time. It waits for both replies before returning the page.' },
  { id: 'pricing', label: 'Pricing', parent: 'Cart', start: 14, duration: 21, detail: 'Pricing finishes in 21 ms. Cart is still waiting for its other child, Stock.' },
  { id: 'stock', label: 'Stock', parent: 'Cart', start: 14, duration: 1570, detail: 'Stock takes 1,570 ms on a cache miss. Open its SELECT child to see what occupies nearly all of that time.' },
  { id: 'select', label: 'SELECT', parent: 'Stock', start: 22, duration: 1550, detail: 'PostgreSQL scans 2.4 million rows to return three. The lookup uses lower(sku), but the existing index is on sku.' },
] as const

type SpanId = typeof spans[number]['id']

const observations: { title: string; body: string; span: SpanId; prompt?: string; action?: string }[] = [
  {
    title: 'A normal median, a slow tail', span: 'gateway',
    body: 'Cart p50 stays at 34 ms as p99 passes one second. At 400 requests per second, three slow requests in every hundred affect 12 customers each second.',
    prompt: 'Follow the gateway span into Cart. Which of its two child calls finishes first?', action: 'Compare the calls',
  },
  {
    title: 'Compare the parallel calls', span: 'stock',
    body: 'Pricing and Stock start together. Pricing returns in 21 ms, while Stock takes 1,570 ms. Cart can only finish after the slower reply arrives.',
    prompt: 'Open the SELECT span. How much of the Stock call does this one query explain?', action: 'Inspect the query',
  },
  {
    title: 'Inspect the cache miss', span: 'select',
    body: 'The database span alone takes 1,550 ms. Its parent, Stock, includes that time. Adding both durations would count the same work twice.',
    prompt: 'Twenty more slow traces show the same query on a cache miss. What changes when the lookup has a matching index?', action: 'Compare the fix',
  },
  {
    title: 'Verify the fix', span: 'select',
    body: 'An index on lower(sku) gives PostgreSQL a direct lookup. Compare a query on a cache miss with the p99 across cart requests.',
  },
]

export function Examples({ onComplete, active }: { onComplete: () => void; active: boolean }) {
  const [step, setStep] = useState(0)
  const [selected, setSelected] = useState<SpanId>('gateway')
  const observation = observations[step]
  const span = spans.find((item) => item.id === selected)!
  const verified = step === observations.length - 1
  const go = (next: number) => {
    setStep(next)
    setSelected(observations[next].span)
    if (next === observations.length - 1) onComplete()
  }
  return (
    <div className="activity-grid">
      <section className="work-panel">
        <div className="panel-heading">
          <div>
            <p className="kicker">Worked example</p>
            <h3 className="panel-title">Request waterfall</h3>
          </div>
        </div>
        <Playback step={step} count={observations.length} onStep={go} active={active} />
        <figure className="dark-canvas trace-example" aria-label="Incident trace, GET /cart">
          <div className="trace-example-head">
            <div><span className="trace-example-label"><GitBranch size={14} aria-hidden /> Incident trace</span><strong>GET /cart</strong></div>
            <div className="trace-example-total"><strong>1.61 <small>s</small></strong><span>Total duration</span></div>
          </div>
          <div className="trace-example-axis" aria-hidden="true">
            <span>Span</span>
            <div><span>0</span><span>0.4</span><span>0.8</span><span>1.2</span><span>1.6 s</span></div>
            <span>Time</span>
          </div>
          <div className="trace-example-rows" role="group" aria-label="Inspect a span">
            {spans.map((item) => (
              <button key={item.id} type="button" aria-pressed={item.id === selected}
                aria-label={`${item.label}, ${item.duration} milliseconds, ${item.parent}`}
                className={`trace-example-row trace-example-${item.id}`} onClick={() => setSelected(item.id)}>
                <span className="trace-example-service">
                  {item.id === 'select' && <CornerDownRight size={11} aria-hidden />}
                  {item.label}
                </span>
                <span className="trace-example-track" aria-hidden="true">
                  <i style={{ left: `${item.start / 1610 * 100}%`, width: `${item.duration / 1610 * 100}%` }} />
                </span>
                <span className="trace-example-value">{item.duration.toLocaleString('en-US')} ms</span>
              </button>
            ))}
          </div>
          <figcaption>Each bar shows one span on the same clock. Select a row to inspect it.</figcaption>
        </figure>
        <section className="trace-example-detail" aria-live="polite" aria-label="Selected span details">
          <div><p className="mini-label">Selected span</p><h3>{span.label}</h3></div>
          <p>{span.detail}</p>
        </section>
      </section>
      <aside className="notes-panel">
        <section className="note-section" aria-live="polite">
          <p className="kicker">Observation {step + 1} of {observations.length}</p>
          <h3>{observation.title}</h3>
          <p>{observation.body}</p>
        </section>
        {verified ? (
          <section className="note-section">
            <p className="mini-label">Index verification</p>
            <table className="trace-example-results" aria-label="Evidence before and after the index fix">
              <thead><tr><th scope="col">Reading</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
              <tbody>
                <tr><th scope="row">Miss query</th><td>1,550 ms</td><td>2 ms</td></tr>
                <tr><th scope="row">Cart p99</th><td>1.61 s</td><td>90 ms</td></tr>
              </tbody>
            </table>
          </section>
        ) : (
          <section className="note-section trace-example-prompt">
            <p className="mini-label">Look closer</p>
            <p>{observation.prompt}</p>
            <button type="button" className="secondary-button" onClick={() => go(step + 1)}>
              {observation.action} <ArrowRight size={15} aria-hidden />
            </button>
          </section>
        )}
      </aside>
    </div>
  )
}
