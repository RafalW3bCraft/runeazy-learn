import { Activity, BookOpen, Check, ChevronDown, CircleHelp } from 'lucide-react'
import { useState } from 'react'
import { Playback } from './Playback'

const readings = [
  { time: 0, count: '12,000', label: 'Read the counter', text: 'Prometheus reads 12,000 requests at the first scrape. This is a running total. A single reading cannot tell you the current traffic rate.' },
  { time: 15, count: '12,300', label: 'Compare two scrapes', text: 'Fifteen seconds later the counter reads 12,300. The cart service handled 300 requests in that interval.' },
  { time: 30, count: '12,600', label: 'Calculate the rate', text: 'The counter rises by another 300 in 15 seconds. Divide the change by elapsed time to get 20 requests per second over this interval.' },
]

function CounterChart({ step, choose }: { step: number; choose: (index: number) => void }) {
  const positions = [8, 50, 92]
  const heights = [79, 50, 21]
  return (
    <div className="counter-chart" role="group" aria-label="Counter samples. Select a dot to inspect its reading.">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path className="area" d="M 8 79 L 50 50 L 92 21 L 92 96 L 8 96 Z" />
        <path className="trend" d="M8 79 L50 50 L92 21" />
        {step > 0 && <path className="trend observed" d={step === 1 ? 'M8 79 L50 50' : 'M8 79 L50 50 L92 21'} />}
      </svg>
      {readings.map((r,i) => (
        <button type="button" aria-label={`${r.time} seconds, ${r.count} requests`} aria-pressed={i === step} key={r.time} onClick={() => choose(i)}
          style={{left: positions[i] + '%', top: heights[i] + '%'}} className="sample-dot">
          <span className="dot-readout">{r.count}</span><span className="dot-core" />
        </button>
      ))}
      <div className="chart-axis">{readings.map((r,i) => <span key={r.time} style={{left: positions[i] + '%'}}>{r.time} s</span>)}</div>
    </div>
  )
}

export function Idea({ active, onComplete }: { active: boolean; onComplete: () => void }) {
  const [step, setStep] = useState(0)
  const [revealed, setRevealed] = useState(false)
  function choose(index: number) {
    setStep(index)
    if (index === readings.length - 1) onComplete()
  }
  return (
    <div className="activity-grid">
      <section className="work-panel">
        <div className="panel-heading"><div><p className="kicker">Interactive figure</p><h3 className="panel-title">The cart request counter</h3></div><Activity className="panel-icon" size={22} /></div>
        <Playback step={step} count={readings.length} onStep={choose} active={active} />
        <div className="dark-canvas counter-canvas">
          <div className="chart-top"><span><i className="signal-dot" /> Prometheus scrapes</span><span className="chart-code">GET /cart</span></div>
          <p className="chart-unit">Total requests</p>
          <CounterChart step={step} choose={choose} />
          <div className="chart-bottom"><span>Elapsed time</span><span><i /> 15 s sample interval</span></div>
        </div>
        <div className="figure-caption" aria-live="polite"><span className="caption-number">0{step + 1}</span><div><h4>{readings[step].label}</h4><p>{readings[step].text}</p></div></div>
      </section>
      <aside className="notes-panel">
        <div className="notes-heading"><BookOpen size={18} /><h3>Reading notes</h3></div>
        <div className="note-section"><h4>Three signals, three questions</h4><dl className="signal-list">
          <div><dt><i className="signal-metric" />Metrics</dt><dd>Did traffic, errors, or latency change?</dd></div>
          <div><dt><i className="signal-log" />Logs</dt><dd>What happened during a particular event?</dd></div>
          <div><dt><i className="signal-trace" />Traces</dt><dd>Which service spent the time on this request?</dd></div>
        </dl></div>
        <div className="check-note"><span className="mini-label"><CircleHelp size={15} /> Quick check</span><p>The counter rises by 300 in 15 seconds. What rate would you report?</p>
          <button type="button" className="answer-toggle" onClick={()=>setRevealed(!revealed)} aria-expanded={revealed}>{revealed ? 'Hide answer' : 'Reveal answer'}<ChevronDown size={15}/></button>
          {revealed && <div className="quick-result"><Check size={16}/><span>20 requests/s. Divide 300 by 15.</span></div>}
        </div>
        <details className="field-note"><summary>In production</summary><p>A process restart can reset its counter. Use a counter-aware rate calculation and a window that includes several scrapes.</p></details>
      </aside>
    </div>
  )
}
