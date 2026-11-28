import { useState } from 'react'
import type { OperatingCase } from '@runeazy/learn-engine/types'
import { RecordTable } from '../quiz/QuizEvidence'
import { ExerciseDialog } from './ExerciseDialog'

export default function OperatingDecision({ exercise, topic, onClose }: { exercise: OperatingCase; topic: string; onClose: () => void }) {
  const [choice, setChoice] = useState<number | null>(null)
  const [checked, setChecked] = useState(false)
  const correct = choice === exercise.answer
  return <ExerciseDialog title="Make an operating decision" onClose={onClose}>
    <section aria-label={topic}><h2 className="case-topic">{topic}</h2><p>{exercise.scenario}</p></section>
    {exercise.record && <div className="decision-record"><RecordTable {...exercise.record} /></div>}
    <fieldset className="policy-options"><legend>Your decision</legend>
      {exercise.options.map((option, index) => <label key={option}>
        <input type="radio" name="operating-decision" checked={choice === index} onChange={() => {
          setChoice(index)
          setChecked(false)
        }} />{option}
      </label>)}
    </fieldset>
    <div className="incident-controls"><button type="button" className="btn" disabled={choice === null} onClick={() => setChecked(true)}>Check decision</button></div>
    <div aria-live="polite" aria-atomic="true">{checked && <p className="incident-verdict" data-recovered={correct}>
      <strong>{correct ? 'Decision supported' : 'Reconsider your decision'}</strong>{correct ? exercise.feedback : exercise.hint ?? exercise.feedback}
    </p>}</div>
  </ExerciseDialog>
}
