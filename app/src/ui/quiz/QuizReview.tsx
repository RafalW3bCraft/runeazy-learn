import { counted } from '../../lib/quizLoop'
import { IncidentDoor } from '../incidents/IncidentDoor'
import { ApplicationCheck } from './ApplicationCheck'
import { WaysBack } from './WaysBack'
import type { QuizNow } from './useQuiz'

export function QuizReview({ now }: { now: QuizNow }) {
  const { quiz, tries, retry, lesson } = now
  const firstMiss = quiz.findIndex((q, i) => tries[i]?.[0] !== q.answer)
  return <section className="quiz-review" aria-label="Answer review">
    <div>
      <h2>Review your answers</h2>
      {lesson.applicationCheck && <ApplicationCheck key={lesson.meta.id} check={lesson.applicationCheck} lessonId={lesson.meta.id} />}
      {quiz.map((q, i) => {
        const choice = tries[i]?.[0]
        const status = counted(quiz, tries, retry, i)
        return <details key={i} open={i === Math.max(firstMiss, 0)}>
          <summary>
            <span>Question {i + 1} · {q.idea || lesson.meta.title}</span>
            <small>{status === 'first' ? 'Right first time' : status === 'again' ? 'Right on return' : 'Review needed'}</small>
          </summary>
          <p className="review-prompt">{q.q}</p>
          <dl>
            <dt>Your first answer</dt><dd>{q.options[choice] ?? 'No answer recorded'}</dd>
            {choice !== q.answer && <><dt>Correct answer</dt><dd>{q.options[q.answer]}</dd></>}
          </dl>
          {q.explain && <p>{q.explain}</p>}
          <WaysBack lesson={lesson} q={q} />
        </details>
      })}
      {lesson.operatingCase && <div className="review-practice"><IncidentDoor lesson={lesson} /></div>}
    </div>
  </section>
}
