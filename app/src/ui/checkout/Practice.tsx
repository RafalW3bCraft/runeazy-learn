import { useId, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, BookOpen, Check, FlaskConical, ListChecks, Play, RotateCcw } from 'lucide-react'
import './practice.css'

type ActivityProps = { onComplete: () => void }
type Policy = 'head' | 'all' | 'tail'

const policies: Record<Policy, { label: string; description: string }> = {
  head: { label: '1% head sampling', description: 'Decide at the gateway when each request starts.' },
  all: { label: 'Keep everything', description: 'Record and store every trace in the batch.' },
  tail: { label: 'Tail sampling', description: 'Collect every trace, then store slow calls and a sample of fast calls.' },
}

// The same input and the same sampled fast request make all three runs directly comparable.
const slowRequests = new Set([24, 48, 72, 96])
const requests = Array.from({ length: 100 }, (_, index) => index + 1)
const sampledRequest = 50
const isKept = (id: number, policy: Policy) => policy === 'all' || id === sampledRequest || (policy === 'tail' && slowRequests.has(id))

function reading(policy: Policy) {
  const kept = requests.filter((id) => isKept(id, policy))
  return {
    slow: kept.filter((id) => slowRequests.has(id)).length,
    stored: kept.length,
    incoming: (policy === 'head' ? kept.length : requests.length) * 4,
  }
}

const baseline = reading('head')

function RequestBatch({ policy, isBaseline }: { policy: Policy; isBaseline: boolean }) {
  const { slow, stored } = reading(policy)
  return (
    <figure className="practice-batch">
      <figcaption>
        <span>{isBaseline && 'Baseline · '}{policies[policy].label}</span>
        <span>100 requests</span>
      </figcaption>
      <div className="request-matrix" role="img" aria-label={`${stored} of 100 requests stored, including ${slow} of 4 slow requests.`}>
        {requests.map((id) => <i key={id} aria-hidden="true" className={`request-mark${slowRequests.has(id) ? ' slow' : ''}${isKept(id, policy) ? ' kept' : ''}`} />)}
      </div>
      <div className="matrix-key" aria-hidden="true">
        <span><i className="request-mark" /> Fast call</span>
        <span><i className="request-mark slow" /> Slow call</span>
        <span><i className="request-mark kept" /> Filled = stored</span>
      </div>
    </figure>
  )
}

const outcome: Record<Policy, string> = {
  head: 'This sample caught one fast request. None of the four slow calls made it into storage. Try a policy that can use the completed duration.',
  all: 'You captured all four slow calls and stored all 100 traces. Can you keep the same slow calls while storing fewer traces?',
  tail: 'You kept all four slow calls and one fast call. Storage drops from 100 traces to five compared with keeping everything. The collector still receives all 400 spans.',
}

export function TryIt({ active, onComplete }: ActivityProps & { active: boolean }) {
  const [selected, setSelected] = useState<Policy>('head')
  const [applied, setApplied] = useState<Policy>('head')
  const [hasRun, setHasRun] = useState(false)
  const field = useId()
  const result = reading(applied)

  function run(event: FormEvent) {
    event.preventDefault()
    setApplied(selected)
    setHasRun(true)
    if (selected === 'tail') onComplete()
  }

  function reset() {
    setSelected('head')
    setApplied('head')
    setHasRun(false)
  }

  return (
    <div className="activity-grid">
      <section className="work-panel practice-work">
        <div className="panel-heading"><div><p className="kicker">Experiment</p><h3 className="panel-title">Sampling experiment</h3></div><FlaskConical className="panel-icon" size={22} aria-hidden="true" /></div>
        {active && <form className="practice-config" onSubmit={run}>
          <div className="playback practice-actions" role="group" aria-label="Experiment controls">
            <button className="play-toggle" type="submit"><Play size={15} aria-hidden="true" /> Run batch</button>
            <button type="button" disabled={!hasRun && selected === 'head'} onClick={reset}><RotateCcw size={14} aria-hidden="true" /> Reset</button>
            <div className="practice-policy">
              <label className="mini-label" htmlFor={field}>Sampling policy</label>
              <select id={field} value={selected} onChange={(e) => setSelected(e.target.value as Policy)} aria-describedby={`${field}-desc`}>
                {(Object.keys(policies) as Policy[]).map((key) => <option value={key} key={key}>{policies[key].label}</option>)}
              </select>
            </div>
          </div>
          <p id={`${field}-desc`} className="muted">{policies[selected].description}</p>
        </form>}
        <RequestBatch policy={applied} isBaseline={!hasRun} />
        <table className="practice-results">
          <caption>Batch results</caption>
          <thead><tr><th scope="col">Measure</th><th scope="col">Baseline</th><th scope="col">{hasRun ? policies[applied].label : 'After run'}</th></tr></thead>
          <tbody>
            <tr><th scope="row">Slow traces saved</th><td>{baseline.slow} of 4</td><td>{hasRun ? `${result.slow} of 4` : '—'}</td></tr>
            <tr><th scope="row">Traces stored</th><td>{baseline.stored}</td><td>{hasRun ? result.stored : '—'}</td></tr>
            <tr><th scope="row">Spans received</th><td>{baseline.incoming}</td><td>{hasRun ? result.incoming : '—'}</td></tr>
          </tbody>
        </table>
      </section>
      <aside className="notes-panel">
        <div className="notes-heading"><BookOpen size={18} aria-hidden="true" /><h3>Experiment notes</h3></div>
        <section className="note-section"><h4>Keep the slow traces</h4>
          <p>Four shoppers waited over a second for stock. Capture all four requests while storing fewer than 100 traces.</p>
        </section>
        <section className="note-section"><h4>What stays constant</h4>
          <p>Each request produces four spans. The batch and its sampling draw stay fixed. At 1% head sampling, the selected request happens to be fast.</p>
        </section>
        <section className="note-section practice-observation" aria-live="polite" aria-atomic="true"><p className="mini-label">{hasRun ? 'What changed' : 'Before you run'}</p>
          {hasRun ? <p>{outcome[applied]}</p> : <p>Which number will change if you move the sampling decision from the gateway to the collector?</p>}
        </section>
      </aside>
    </div>
  )
}

const questions = [
  {
    title: 'Read the latency shift',
    prompt: 'Which explanation best fits the stock service measurements after deployment?',
    evidence: [['Median (p50)', '15 → 15 ms'], ['Mean', '15 → 61 ms'], ['Errors', '0 → 0']],
    guide: 'The median describes the middle request. The mean includes the entire batch, even rare requests that took a very long time.',
    options: [
      ['Every request took about 46 ms longer.', 'If every request had slowed by 46 ms, the median would have moved as well.'],
      ['A small share of requests took much longer.', 'A few long waits can pull the mean up while the middle request stays at 15 ms. Check p99, then inspect one slow trace.'],
      ['Most calls failed immediately.', 'The error count stayed at zero. Fast failures would also pull durations down.'],
    ],
    correct: 1,
  },
  {
    title: 'Find the missing trace',
    prompt: 'Support has a trace ID from a failed cart request. With 1% head sampling, how likely is it that the trace was stored?',
    evidence: [['Request', 'GET /cart'], ['Status', '503'], ['Head sample', '1%']],
    guide: 'A service can write a trace ID to its log even when the sampling policy skips the trace. Think about when a head sampler makes its decision.',
    options: [
      ['Certain. A failure always triggers recording.', 'A head sampler makes its choice before the response arrives. It cannot use the final status.'],
      ['Impossible. Failed requests have no trace ID.', 'A failed request can carry a trace ID and can be sampled. Its status does not exclude it.'],
      ['About one chance in a hundred.', 'The gateway made its 1% decision before the failure occurred. The log can survive independently of the recorded spans.'],
    ],
    correct: 2,
  },
]

export function QuizIt({ onComplete }: ActivityProps) {
  const [index, setIndex] = useState(0)
  const [choice, setChoice] = useState<number | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const field = useId()
  const prompt = useRef<HTMLLegendElement>(null)
  const question = questions[index]
  const correct = choice === question.correct
  const last = index === questions.length - 1

  function changeQuestion(next: number) {
    setIndex(next)
    setChoice(null)
    setSubmitted(false)
    requestAnimationFrame(() => prompt.current?.focus())
  }

  function check(event: FormEvent) {
    event.preventDefault()
    if (choice === null || submitted) return
    setSubmitted(true)
    if (correct && last) onComplete()
  }

  return (
    <div className="activity-grid">
      <section className="work-panel practice-work">
        <div className="panel-heading"><div><p className="kicker">Question {index + 1} of {questions.length}</p><h3 className="panel-title">{question.title}</h3></div><ListChecks className="panel-icon" size={22} aria-hidden="true" /></div>
        <dl className="quiz-evidence">
          {question.evidence.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        <form className="practice-quiz" onSubmit={check}>
          <fieldset>
            <legend ref={prompt} tabIndex={-1}>{question.prompt}</legend>
            <div className="practice-choices">
              {question.options.map(([answer], i) => (
                <label key={answer} className={`practice-choice${i === choice ? ' chosen' : ''}`}>
                  <input type="radio" name={field} checked={i === choice} disabled={submitted} onChange={() => setChoice(i)} />
                  <span>{answer}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {submitted && choice !== null && (
            <div role="status" className={`practice-feedback${correct ? ' success' : ''}`}>
              <strong>{correct ? (last ? 'Both questions complete' : 'Correct') : 'Take another look'}</strong>
              <p>{question.options[choice][1]}</p>
            </div>
          )}
          <div className="actions">
            {!submitted && <button className="primary-button" type="submit" disabled={choice === null}>Check answer <Check size={16} aria-hidden="true" /></button>}
            {submitted && !correct && <button className="secondary-button" type="button" onClick={() => changeQuestion(index)}><RotateCcw size={15} aria-hidden="true" /> Try again</button>}
            {submitted && correct && !last && <button className="primary-button" type="button" onClick={() => changeQuestion(index + 1)}>Next question <ArrowRight size={15} aria-hidden="true" /></button>}
            {submitted && correct && last && <button className="secondary-button" type="button" onClick={() => changeQuestion(0)}><RotateCcw size={15} aria-hidden="true" /> Restart quiz</button>}
          </div>
        </form>
      </section>
      <aside className="notes-panel">
        <div className="notes-heading"><BookOpen size={18} aria-hidden="true" /><h3>Reading notes</h3></div>
        <section className="note-section"><h4>{index === 0 ? 'Look at the distribution' : 'Follow the sampling decision'}</h4>
          <p>{index === 0 ? 'One number can hide a very different experience for a handful of shoppers. Use the readings together to decide which explanation is plausible.' : 'Support can use the log and the tracing backend independently. A trace ID helps you join their records when both exist.'}</p>
        </section>
        <details className="note-section practice-hint" key={index}><summary>Need a hint?</summary><p>{question.guide}</p></details>
      </aside>
    </div>
  )
}
