import type { QuizEvidenceTable, QuizQuestion } from '@runeazy/learn-engine/types'

/** A question with a numerical replay shows its inputs until the replay is unlocked. */
export function visibleEvidence(question: QuizQuestion | undefined, settled: boolean) {
  return question?.replay && settled ? undefined : question?.evidence
}

export function RecordTable({ title, context, columns, rows }: QuizEvidenceTable) {
  return <table>
    <caption><strong className="lesson-heading">{title}</strong><span>{context}</span></caption>
    <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{rows.map(([label, ...cells]) => <tr key={label}>
      <th scope="row">{label}</th>{cells.map((cell, i) => <td key={columns[i + 1]}>{cell}</td>)}
    </tr>)}</tbody>
  </table>
}

export function QuizEvidence({ evidence, settled, inNotes = false }: { evidence: NonNullable<QuizQuestion['evidence']>; settled: boolean; inNotes?: boolean }) {
  return <section className={inNotes ? 'decision-record' : 'quiz-record'} aria-label={evidence.title}>
    <div>
      <RecordTable {...evidence} />
      {settled && evidence.finding && <p className="quiz-finding">{evidence.finding}</p>}
      {settled && evidence.workedExample && <RecordTable {...evidence.workedExample} />}
    </div>
  </section>
}
