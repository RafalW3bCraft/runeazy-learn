import { useEffect, useRef, useState } from 'react'
import type { Comparison, PolicyResult } from './checkoutPolicies'

export function PolicyComparison({ exercise }: { exercise: Comparison }) {
  const [choice, setChoice] = useState<number | null>(null)
  const [result, setResult] = useState<PolicyResult | null>(null)
  const evidence = useRef<HTMLElement>(null)
  useEffect(() => {
    if (result) evidence.current?.scrollIntoView({ block: 'nearest' })
  }, [result])
  return <>
    <p>{exercise.brief}</p>
    <ul className="policy-cases">{exercise.cases.map((c) => <li key={c}>{c}</li>)}</ul>
    <fieldset className="policy-options">
      <legend>{exercise.control}</legend>
      {exercise.options.map((option, i) => <label key={option}>
        <input type="radio" name="checkout-policy" checked={choice === i} onChange={() => {
          setChoice(i)
          setResult(null)
        }} />
        {option}
      </label>)}
    </fieldset>
    <div className="incident-controls">
      <button type="button" className="btn" disabled={choice === null} onClick={() => {
        if (choice !== null) setResult(exercise.run(choice))
      }}>Run both cases</button>
    </div>
    <div aria-live="polite">{result && <section ref={evidence} aria-label="Policy results">
      <table><caption>Observed outcomes</caption><thead><tr>{exercise.columns.map((c) => <th scope="col" key={c}>{c}</th>)}</tr></thead>
        <tbody>{result.rows.map(([label, ...values]) => <tr key={label}><th scope="row">{label}</th>{values.map((v, i) => <td key={i}>{v}</td>)}</tr>)}</tbody>
      </table>
      <p className="incident-verdict" data-recovered={result.passed}><strong>{result.passed ? 'Both cases meet the goal' : 'The policy misses the goal'}</strong>{result.reason}</p>
    </section>}</div>
  </>
}
