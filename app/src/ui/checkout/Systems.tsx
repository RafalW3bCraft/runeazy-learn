import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowRight, Check, Circle, Database, ExternalLink, GitBranch, Inbox, Layers3, Monitor, Radio, Search } from 'lucide-react'
import { Playback } from './Playback'
import './systems.css'

const zipkinParts = [
  {
    name: 'Finagle', role: 'Record', icon: GitBranch,
    description: 'When a sampled request enters the service, Finagle passes its trace identifiers on each call. Each participating service records its own timing.',
    evidence: 'One trace ID connects work across services.',
  },
  {
    name: 'Scribe', role: 'Transport', icon: Radio,
    description: 'Each service sends its recorded spans through Scribe. Timing records can reach the collector after the customer has received a response.',
    evidence: 'Scribe carries completed spans to Zipkin.',
  },
  {
    name: 'Collector', role: 'Ingest', icon: Inbox,
    description: 'The collector receives span records from Scribe and writes them to Cassandra with indexes so traces can be found later.',
    evidence: 'A successful write makes the spans available to the query side.',
  },
  {
    name: 'Cassandra', role: 'Store', icon: Database,
    description: 'Cassandra holds the collected spans and their lookup indexes. Stored spans from different services can be retrieved as one trace.',
    evidence: 'An index lets the query daemon look up matching traces.',
  },
  {
    name: 'Query daemon', role: 'Retrieve', icon: Search,
    description: 'The query daemon uses the indexes to find traces for the web UI. An engineer can then inspect each service’s time on the same scale.',
    evidence: 'The web UI depends on a successful trace lookup.',
  },
] as const

const lookupQuestion = 'Cassandra has the spans and indexes. Which component should retrieve the trace for the web UI?'

export function RealSystem({ onComplete }: { onComplete: () => void }) {
  const [selected, setSelected] = useState(0)
  const [checking, setChecking] = useState(false)
  const [answer, setAnswer] = useState<number | null>(null)
  const firstNode = useRef<HTMLButtonElement>(null)
  const part = zipkinParts[selected]
  const solved = answer === 4

  useEffect(() => {
    if (checking) {
      firstNode.current?.focus({ preventScroll: true })
      firstNode.current?.scrollIntoView({ block: 'center' })
    }
  }, [checking])

  function inspect(index: number) {
    setSelected(index)
    if (checking && !solved) {
      setAnswer(index)
      if (index === 4) onComplete()
    }
  }

  function node(index: number) {
    const component = zipkinParts[index]
    const Icon = component.icon
    return (
      <button type="button" className="sys-node" aria-label={component.name + ', ' + component.role}
        ref={index === 0 ? firstNode : undefined} aria-describedby={checking ? 'sys-lookup-question' : undefined}
        aria-pressed={selected === index} onClick={() => inspect(index)}>
        <span className="sys-node-icon"><Icon size={23} aria-hidden /></span>
        <strong>{component.name}</strong>
        <span>{component.role}</span>
      </button>
    )
  }

  return (
    <div className="activity-grid">
      <section className="work-panel">
        <div className="panel-heading">
          <div><p className="kicker">Architecture map</p><h3 className="panel-title">Span storage and lookup</h3></div>
        </div>
        <div className="sys-map">
          {checking && <div className="sys-diagnosis">
            <p className="mini-label">Diagnosis</p>
            <p id="sys-lookup-question">{lookupQuestion}</p>
            <div className="feedback sys-result" data-result={answer === null ? 'prompt' : solved ? 'correct' : 'retry'} role="status">{answer === null ? 'Select a component on the map.' : solved
              ? 'Correct. The query daemon reads the indexes and returns the trace to the UI.'
              : zipkinParts[answer].evidence + ' Follow the read path and try again.'}</div>
          </div>}
          <p className="mini-label sys-lane-title">Write path</p>
          <ol className="sys-write">
            {zipkinParts.slice(0, 4).map((component, i) => (
              <li key={component.name}>{node(i)}{i < 3 && <ArrowRight size={15} aria-hidden className="sys-link" />}</li>
            ))}
          </ol>
          <div className="sys-read">
            <p className="mini-label sys-lane-title">Read path</p>
            <div className="sys-read-nodes">
              <div className="sys-output"><Monitor size={20} aria-hidden /><strong>Web UI</strong></div>
              <ArrowRight size={16} aria-hidden className="sys-back-arrow" />
              {node(4)}
              <span className="sys-from-store"><ArrowDown size={15} aria-hidden />From storage<ArrowRight size={15} className="sys-retrieved" aria-hidden /></span>
            </div>
          </div>
        </div>
        <div className="sys-readout" aria-live="polite">
          <p className="mini-label">{part.role}</p>
          <h3>{part.name}</h3>
          <p>{part.description}</p>
        </div>
      </section>
      <aside className="notes-panel">
        <section className="note-section">
          <p className="kicker">Twitter · 2012</p>
          <h3>Where the time went</h3>
          <p>Twitter engineers used Zipkin to spot slow MySQL queries and unnecessary cache calls. The trace showed how much time each service added.</p>
          <a className="sys-source" href="https://blog.x.com/en/engineering/distributed-systems-tracing-with-zipkin" target="_blank" rel="noreferrer">
            Twitter Engineering, June 2012 <ExternalLink size={14} aria-hidden />
          </a>
        </section>
        {!checking && <section className="note-section">
          <p className="kicker">Diagnosis</p>
          <h3>Where would you look?</h3>
          <p>{lookupQuestion}</p>
          <button className="secondary-button" type="button" onClick={() => setChecking(true)}>Answer on the map <ArrowRight size={15} aria-hidden /></button>
        </section>}
      </aside>
    </div>
  )
}

// Short span IDs keep the parent relationships readable. Durations are inclusive.
const spans = [
  { id: 'g', name: 'Gateway', operation: 'GET /cart', ms: 1610, parent: null },
  { id: 'c', name: 'Cart handler', operation: 'GET /cart', ms: 1600, parent: 'g' },
  { id: 'cp', name: 'Pricing call', operation: 'Cart → pricing', ms: 23, parent: 'c' },
  { id: 'p', name: 'Pricing handler', operation: 'GET /prices', ms: 21, parent: 'cp' },
  { id: 'cs', name: 'Stock call', operation: 'Cart → stock', ms: 1580, parent: 'c' },
  { id: 's', name: 'Stock handler', operation: 'GET /stock', ms: 1570, parent: 'cs' },
  { id: 'q', name: 'Stock query', operation: 'SELECT stock_levels', ms: 1550, parent: 's' },
] as const

const assembly = [
  { title: 'Stock arrives first', detail: 'The first batch contains the stock handler and its SQL query. The query has a parent in this batch. The stock handler is waiting for its caller.', received: ['s', 'q'] },
  { title: 'A parent is missing', detail: 'The cart and pricing spans have arrived. The cart handler names the gateway as its parent, but that span is still in transit. This leaves one orphan.', received: ['c', 'cp', 'p', 'cs', 's', 'q'] },
  { title: 'The tree connects', detail: 'The gateway span arrives with no parent. Its ID matches the cart handler’s parent ID, joining all seven spans under one root.', received: ['g', 'c', 'cp', 'p', 'cs', 's', 'q'] },
  { title: 'Find the slow leaf', detail: 'The gateway took 1,610 ms. Select the leaf span that accounts for most of that time. A leaf has no recorded children.', received: ['g', 'c', 'cp', 'p', 'cs', 's', 'q'] },
]

type Span = (typeof spans)[number]

export function Inside({ active, onComplete }: { active: boolean; onComplete: () => void }) {
  const [step, setStep] = useState(0)
  const [inspected, setInspected] = useState<Span | null>(null)
  const [solved, setSolved] = useState(false)
  const stage = assembly[step]
  const received = spans.filter(span => stage.received.includes(span.id))
  const roots = received.filter(span => !span.parent || !stage.received.includes(span.parent))
  const orphans = roots.filter(span => span.parent)
  const challenge = step === assembly.length - 1

  const changeStep = useCallback((next: number) => {
    setStep(next)
    setInspected(null)
  }, [])

  function select(span: Span) {
    setInspected(span)
    if (challenge && span.id === 'q' && !solved) {
      setSolved(true)
      onComplete()
    }
  }

  function branch(span: Span) {
    const children = received.filter(child => child.parent === span.id)
    const orphan = Boolean(span.parent && !stage.received.includes(span.parent))
    return (
      <li key={span.id}>
        <button type="button" className="sys-span" aria-pressed={inspected?.id === span.id} onClick={() => select(span)}>
          <span className="sys-span-name">
            {children.length ? <GitBranch size={15} aria-hidden /> : <Circle size={10} aria-hidden />}
            <span>{span.name}</span>{orphan && <span className="sys-missing">Missing parent</span>}
          </span>
          <span className="sys-duration">{span.ms.toLocaleString('en-US')} ms</span>
        </button>
        {children.length > 0 && <ul>{children.map(branch)}</ul>}
      </li>
    )
  }

  const diagnosis = solved
    ? 'Correct. The stock query consumed 1,550 of the gateway’s 1,610 ms. Its parent spans include that same time.'
    : inspected?.id === 'p' ? 'Pricing is a leaf, but it took only 21 ms. Compare it with the leaf in the stock branch.'
    : 'That span includes work performed by its children. Follow the longer branch to its leaf.'

  return (
    <div className="activity-grid">
      <section className="work-panel">
        <div className="panel-heading"><div><p className="kicker">Collector internals</p><h3 className="panel-title">Parent and child spans</h3></div></div>
        <Playback step={step} count={assembly.length} onStep={changeStep} active={active} />
        <div className="sys-tree-zone">
          <div className="sys-tree-head"><span><Layers3 size={16} aria-hidden />Trace <code>5c1e9a0b…</code></span><span>{received.length} of 7 spans</span></div>
          <ul className="sys-tree" aria-label="Received span tree">{roots.map(branch)}</ul>
          <div className={'sys-tree-state' + (orphans.length ? ' has-orphan' : '')}>
            {orphans.length ? <GitBranch size={15} aria-hidden /> : <Check size={15} aria-hidden />}
            {orphans.length ? 'One span is waiting for its parent.' : 'All spans connect to the gateway.'}
          </div>
        </div>
      </section>
      <aside className="notes-panel">
        <section className="note-section" aria-live="polite">
          <p className="kicker">Step {step + 1} of {assembly.length}</p>
          <h3>{stage.title}</h3><p>{stage.detail}</p>
          {challenge && (inspected || solved) && <p className="feedback sys-result" data-result={solved ? 'correct' : 'retry'} role="status">{diagnosis}</p>}
        </section>
        <section className="note-section">
          <p className="kicker">Span inspector</p>
          {inspected ? <>
            <h3>{inspected.name}</h3>
            <dl className="sys-fields">
              <div><dt>Operation</dt><dd>{inspected.operation}</dd></div>
              <div><dt>Span ID</dt><dd>{inspected.id}</dd></div>
              <div><dt>Parent ID</dt><dd>{inspected.parent ?? 'None · root span'}</dd></div>
              <div><dt>Duration</dt><dd>{inspected.ms.toLocaleString('en-US')} ms</dd></div>
            </dl>
          </> : <p>Select a span to inspect its ID, parent, and duration.</p>}
        </section>
      </aside>
    </div>
  )
}
