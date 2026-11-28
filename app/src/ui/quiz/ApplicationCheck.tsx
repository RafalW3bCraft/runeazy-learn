import { useId, useState } from 'react'
import type { ApplicationCheck as Check } from '@runeazy/learn-engine/types'
import { useAppStore } from '../../store/useAppStore'

export function answerMatches(value: string, expected: string) {
  const clean = (v: string) => v.trim().toLowerCase()
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/
  if (decimal.test(expected)) {
    const trimmed = value.trim()
    const grouped = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/
    const number = grouped.test(trimmed) ? trimmed.replaceAll(',', '') : trimmed
    return decimal.test(number) && Number(number) === Number(expected)
  }
  return clean(value) === clean(expected)
}

export function ApplicationCheck({ check, lessonId }: { check: Check; lessonId: string }) {
  const id = useId()
  const [answer, setAnswer] = useState('')
  const [submitted, setSubmitted] = useState<string | null>(null)
  const [misses, setMisses] = useState(0)
  const [shown, setShown] = useState(false)
  const matched = submitted !== null && answerMatches(submitted, check.answer)
  const offerHint = Boolean(check.hint && !matched && misses === 1 && !shown)
  const openSetup = () => {
    const store = useAppStore.getState()
    if (!check.setup || store.lessonId !== lessonId) return
    store.openSandbox()
    store.resetSim()
    store.applySetup([{ set: check.setup }])
  }

  return <details className="application-check">
    <summary>Try a new case</summary>
    <form onSubmit={event => {
      event.preventDefault()
      const next = answer.trim()
      if (!next || next === submitted) return
      if (!answerMatches(next, check.answer)) setMisses(count => count + 1)
      setSubmitted(next)
    }}>
      <label htmlFor={id} className="review-prompt">{check.prompt}</label>
      {check.inputs && <dl className="application-inputs">{check.inputs.map(([name, value]) =>
        <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      <p id={id + '-format'}>{check.format}</p>
      <div className="application-entry">
        <input id={id} aria-describedby={id + '-format'} inputMode={Number.isFinite(Number(check.answer)) ? 'decimal' : 'text'} value={answer} autoComplete="off" onChange={event => setAnswer(event.target.value)} />
        <button type="submit" className="btn" disabled={!answer.trim() || answer.trim() === submitted}>Check prediction</button>
      </div>
      {submitted !== null && <div className="quiz-finding" role="status">
        {offerHint ? <>
          <strong>Recheck your prediction.</strong>
          <p>{check.hint}</p>
          <button type="button" className="btn" onClick={() => setShown(true)}>Show worked answer</button>
        </> : <>
          <strong>{matched ? 'Prediction matches.' : 'Expected answer: ' + check.answer + '.'}</strong>
          <p>{check.explain}</p>
          {check.setup && <button type="button" className="btn" onClick={openSetup}>Run these settings</button>}
        </>}
      </div>}
    </form>
  </details>
}
