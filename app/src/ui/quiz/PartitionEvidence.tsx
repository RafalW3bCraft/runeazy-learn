import type { QuizQuestion } from '@runeazy/learn-engine/types'
import type { QuizNow } from './useQuiz'

export function scanResult({ days, firstDay, dailyGiB }: NonNullable<QuizQuestion['partitions']>) {
  const included = days - firstDay + 1
  return `${included} days × ${dailyGiB} GiB = ${included * dailyGiB} GiB scanned`
}

export function PartitionEvidence({ now }: { now: QuizNow }) {
  const { days, firstDay, dailyGiB } = now.q!.partitions!
  const reveal = now.loop?.settled
  return <section className="partition-quiz" aria-label="Daily sales partitions">
    <div><h2 className="lesson-heading">Daily sales partitions</h2>
      <p>Filter from day {firstDay} through day {days}. The selected columns occupy {dailyGiB} GiB each day.</p>
      <ol>{Array.from({ length: days }, (_, i) => <li key={i} data-state={reveal ? (i + 1 < firstDay ? 'pruned' : 'read') : undefined}>
        <b>Day {i + 1}</b><span>{dailyGiB} GiB</span>{reveal && <small>{i + 1 < firstDay ? 'Skipped' : 'Scanned'}</small>}
      </li>)}</ol>
    </div>
  </section>
}
