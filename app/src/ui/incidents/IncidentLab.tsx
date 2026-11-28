import { useEffect, useRef, useState } from 'react'
import { canary, kafka, queue, type Incident } from './exercises'
import { PolicyComparison } from './PolicyComparison'
import { QuorumDeadline, WalDiagnosis } from './ReplicaReadLabs'
import { sessionComparison } from './replicaReads'
import { bulkheadComparison, deadlineComparison, paymentComparison } from './checkoutPolicies'
import type { IncidentId } from './IncidentDoor'
import { ExerciseDialog } from './ExerciseDialog'

function Exercise<S, A extends string>({ lesson }: { lesson: Incident<S, A> }) {
  const verdict = useRef<HTMLDivElement>(null)
  const [sample, setSample] = useState(lesson.initial)
  const [seconds, setSeconds] = useState(0)
  const [action, setAction] = useState(lesson.actions[0].value)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    if (checked) verdict.current?.scrollIntoView({ block: 'nearest' })
  }, [checked])

  function observe() {
    setSample(lesson.advance(sample, action))
    setSeconds(seconds + 10)
    setChecked(false)
  }
  function reset() {
    setSample(lesson.initial)
    setSeconds(0)
    setAction(lesson.actions[0].value)
    setChecked(false)
  }
  const result = checked && lesson.verify(sample)
  return <>
    <p>{lesson.brief}</p>
    <details open><summary>How to read the evidence</summary><p>{lesson.policy}</p></details>
    <section aria-label="Observation">
      <table>
        <caption>Observation at {seconds} s <span>· last 10 seconds</span></caption>
        <thead><tr>{lesson.columns.map((label) => <th scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{lesson.rows(sample).map(([name, ...values]) => <tr key={name}><th scope="row">{name}</th>{values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
      </table>
      <p aria-live="polite" aria-atomic="true"><strong>{seconds} s</strong> · {lesson.summary(sample)}</p>
    </section>
    <div className="incident-controls">
      <label>{lesson.control}<select value={action} onChange={(event) => setAction(lesson.actions.find((a) => a.value === event.target.value)!.value)}>
        {lesson.actions.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
      </select></label>
      <button type="button" className="btn" onClick={observe}>Observe next 10 s</button>
    </div>
    <footer><button type="button" className="btn" onClick={() => setChecked(true)}>Check recovery</button><button type="button" className="btn" onClick={reset}>Start over</button></footer>
    <div ref={verdict} aria-live="polite">{result && <p className="incident-verdict" data-recovered={result.recovered}>
      <strong>{result.recovered ? 'Recovery verified' : 'Still investigating'}</strong>{result.reason}
    </p>}</div>
  </>
}

function Activity({ id }: { id: IncidentId }) {
  switch (id) {
    case 'pg-inside-streaming-replication': return <WalDiagnosis />
    case 'quorums': return <QuorumDeadline />
    case 'consistency-models': return <PolicyComparison exercise={sessionComparison} />
    case 'message-queues': return <Exercise lesson={queue} />
    case 'kafka-partitions': return <Exercise lesson={kafka} />
    case 'safe-deploys': return <Exercise lesson={canary} />
    case 'timeouts-retries-backoff': return <PolicyComparison exercise={deadlineComparison} />
    case 'idempotency': return <PolicyComparison exercise={paymentComparison} />
    case 'circuit-breakers-bulkheads': return <PolicyComparison exercise={bulkheadComparison} />
  }
}

export default function IncidentLab({ id, title, onClose }: { id: IncidentId; title: string; onClose: () => void }) {
  return <ExerciseDialog title={title} onClose={onClose}><Activity id={id} /></ExerciseDialog>
}
