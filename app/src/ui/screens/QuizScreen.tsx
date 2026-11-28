import type { PropsWithChildren } from 'react'
import { PartitionEvidence, scanResult } from '../quiz/PartitionEvidence'
import { QuizEvidence, visibleEvidence } from '../quiz/QuizEvidence'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { TopicScene } from '../frame/TopicScene'
import { courseTopic } from '../../lib/course'
import { nextWords, replayFlag } from '../../lib/quizLoop'
import { useAppStore } from '../../store/useAppStore'
import { FlagLine } from '../frame/FlagLine'
import { Caption } from '../frame/Caption'
import { EvidenceGauges } from '../quiz/EvidenceGauges'
import { IdeaCaption, IdeaReplay } from '../quiz/IdeaReplay'
import { QuizLoop } from '../quiz/QuizLoop'
import { backInQuiz, goBack, goNext, useQuizNow, useQuizStage } from '../quiz/useQuiz'
import { useFlag } from './shared/flag'
import { useStepNext } from './shared/stepNext'
import type { NextSpec, Screen } from './types'

/** Tables and partition diagrams have their own headings. Other questions caption the system or replay. */
function QuizCaption() {
  const now = useQuizNow()
  const f = useFlag()
  const rps = useAppStore((s) => s.params.rps)
  if (!now?.item || !now.q || now.q.partitions || visibleEvidence(now.q, Boolean(now.loop?.settled))) return null
  if (!now.q.replay) return <IdeaCaption lesson={now.lesson} q={now.q} />
  const phrases = now.loop?.settled ? replayFlag(now.lesson, now.q.replay, now.item.question, rps) : f.phrases
  return <Caption claim="Live system" kicker={<FlagLine phrases={phrases} failure={f.failure} live={f.live} />} />
}

/** The margin: the question and its loop. It also runs the replay on the stage (useQuizStage). */
function QuizMargin({ children }: PropsWithChildren) {
  const now = useQuizNow()
  useQuizStage(now)
  if (!now) return null
  return (
    <div className="is-quiz-m">
      <QuizLoop now={now}>{children}</QuizLoop>
    </div>
  )
}

/** The strip: the evidence of the replay (05), or the idea's messages when the question has no replay (05 no replay). */
function QuizStrip() {
  const now = useQuizNow()
  if (!now?.item || !now.q) return null
  const evidence = visibleEvidence(now.q, Boolean(now.loop?.settled))
  if (evidence) return <p className="scan-total">{evidence.inspect}</p>
  if (now.q.partitions) return <p className="scan-total" aria-live="polite">{now.loop?.settled
    ? scanResult(now.q.partitions)
    : 'Predict the scan. The partition results open after you answer.'}</p>
  if (!now.q.replay) return <IdeaReplay lesson={now.lesson} q={now.q} />
  return <EvidenceGauges lesson={now.lesson} question={now.item.question} settled={Boolean(now.loop?.settled)} />
}

/**
 * The title block of the quiz (DESIGN.md 3): "Caching · Quiz · Question 2 of 4 · Why"; Next names the next question
 * by its idea ("Next: Question 3 of 4", "About idea 4, LRU eviction") and Then the one after ("Question 4 of 4, then
 * question 2 again"). While a question waits for its answer Next waits too. After the last, Next is the next step.
 */
function useQuizNext(): NextSpec {
  const base = useStepNext('quiz')
  const now = useQuizNow()
  if (!now) return base
  const title = courseTopic(now.lesson.meta.id)?.title ?? now.lesson.meta.title
  const of = now.quiz.length
  const back = backInQuiz(now) ? { label: 'Back', onClick: goBack } : base.back
  if (!now.item || !now.loop) return { ...base, position: [title, 'Quiz', 'Quiz results'], back }
  const { question, again } = now.item
  const settled = now.loop.settled
  const phase = settled ? 'Review the reasoning' : now.loop.phase === 'think' ? 'Try again' : 'Choose an answer'
  const position = [title, 'Quiz', again ? `Question ${question + 1} again` : `Question ${question + 1} of ${of}`, phase]
  const words = nextWords(now.lesson, now.order, now.pos)
  const then = words ? (words.then ?? { lead: base.next.large }) : base.then
  if (!settled)
    return {
      position,
      back,
      next: { small: position[2], large: 'Choose an answer', waiting: true },
      then,
    }
  // After the last question: the result first (passed or not, and what counts), then the next step from there.
  if (!words) return { position, back, next: { small: 'Next: The result', large: 'Your score, and whether the quiz counts', onClick: goNext }, then: { lead: base.next.large } }
  return { position, back, next: { small: words.small, large: words.large, onClick: goNext }, then }
}

/** Practise, Quiz (05, 05 no replay): the five stops per question, replayed on the live system. */
function QuizStage() {
  const now = useQuizNow()
  const phone = useIsPhone()
  if (now && !now.item) return null
  const settled = Boolean(now?.loop?.settled)
  const evidence = visibleEvidence(now?.q, settled)
  if (evidence) return phone ? null : <QuizEvidence evidence={evidence} settled={settled} />
  return now?.q?.partitions ? <PartitionEvidence now={now} /> : <TopicScene />
}

const QuizScreen: Screen = {
  Stage: QuizStage,
  kind: 'live',
  Caption: QuizCaption,
  Margin: QuizMargin,
  Strip: QuizStrip,
  useNext: useQuizNext,
  regions: { strip: 'is-quiz' },
  labels: { stage: 'Question evidence', margin: 'The question', strip: 'What to inspect' },
}
export default QuizScreen
