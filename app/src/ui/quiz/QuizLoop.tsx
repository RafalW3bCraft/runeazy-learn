import { Check, X } from 'lucide-react'
import { useEffect, useRef, type PropsWithChildren } from 'react'
import type { Lesson } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { lessonStatus } from '../../lib/progress'
import { counted, ideaOf, quizCounts, quizResult, replayDo, said } from '../../lib/quizLoop'
import { quizWatch } from '@runeazy/learn-engine/lib/watch'
import { useAppStore } from '../../store/useAppStore'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { Button } from '../parts/Button'
import { HonestLine } from './HonestLine'
import { OptionList } from './OptionList'
import { applyReplay, pick, takeAgain, useQuizView, type QuizNow } from './useQuiz'
import { WaysBack } from './WaysBack'
import { QuizEvidence, visibleEvidence } from './QuizEvidence'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { md } from '../../lib/markdown'
import { canSpeak, useTeacher } from '../../lib/teacher'
import { QuizReview } from './QuizReview'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { LESSON_STAGE, showLessonSection } from '../frame/LessonSections'
import '../practise/learning.css'

/** One pip per question (margin.css .pips): right the first time, missed, here, to come. */
function QuizPips({ now, compact }: { now: QuizNow; compact?: boolean }) {
  const { quiz, tries, retry, item } = now
  return (
    <ol className={cls('pips', compact && 'quiz-progress')} aria-label="Questions">
      {quiz.map((q, i) => {
        const here = item?.question === i
        const count = counted(quiz, tries, retry, i)
        const settledFirst = (tries[i]?.length ?? 0) > 0 && (tries[i][0] === q.answer || tries[i].length >= 2)
        const state = count === 'first' ? 'right' : settledFirst ? 'wrong' : here ? 'here' : 'todo'
        const title = `${i + 1}. ${state === 'right' ? 'Right first time' : state === 'wrong' ? (count === 'again' ? 'Missed, then right when it came back' : `Missed, comes back after question ${quiz.length}`) : here ? 'Here' : 'To come'}`
        return (
          <li key={i} className={cls('pip', state !== 'todo' && `is-${state}`, here && state === 'wrong' && 'is-here-q')} aria-current={here ? 'step' : undefined} title={title} aria-label={title}>
            {!compact && (state === 'right' ? <Check className="ic" aria-hidden /> : state === 'wrong' ? <X className="ic" aria-hidden /> : i + 1)}
          </li>
        )
      })}
    </ol>
  )
}

/** The words of the Watch stop when the question has a replay: "On the stage: Database reads / s (A) 2.1 to 10.0." */
function ReplayWatch({ lesson, question }: { lesson: Lesson; question: number }) {
  const q = lesson.quiz[question]
  const stats = useAppStore((s) => s.stats)
  const moved = useQuizView((v) => (v.moved?.lessonId === lesson.meta.id && v.moved.question === question ? v.moved : null))
  const key = quizWatch(q, stats).A
  const stat = stats.find((s) => `${s.node ?? ''}|${s.label}` === key)
  const was = moved?.was.find((r) => r.key === key)
  return (
    <>
      On the stage: <span className="hl">{q.replay!.metric}</span>{' '}
      <Balloon state="on" className="is-inline" label="Watch A">
        A
      </Balloon>
      {was && stat ? (
        <>
          {' '}
          <b className="num">{said(was.shown)}</b> to <b className="num">{said(String(stat.value))}</b>.
        </>
      ) : (
        '.'
      )}
    </>
  )
}

/**
 * The end of the quiz: every question's pip, the score of first answers, whether it is passed (by the store's own
 * rule, quizCounts), an earlier pass that still stands, what the topic still needs, and a new attempt.
 */
function QuizDone({ now, children }: PropsWithChildren<{ now: QuizNow }>) {
  const record = useAppStore((s) => s.progress[now.lesson.meta.id])
  const status = lessonStatus(now.lesson, record)
  const { ideas, practice } = status.core
  const left = { ideas: ideas.total - ideas.done, practice: practice.total - practice.done, challenges: now.lesson.missions.length > 0 }
  const result = quizResult(now.quiz, now.tries, now.retry, Boolean(record?.quiz?.passed) && !quizCounts(now.quiz, now.tries, now.retry), left)
  return (
    <div className="m-body is-quiz">
      <h1 className="q-text lesson-heading">{result.heading}</h1>
      <header className="quiz-position">
        <span className="m-t">
          Quiz<span>done</span>
        </span>
        <QuizPips now={now} />
      </header>
      {children}
      {result.lines.map((line) => (
        <p key={line} className="st-b">
          {line}
        </p>
      ))}
      <QuizReview now={now} />
      <div>
        <Button onClick={takeAgain}>Take the quiz again</Button>
      </div>
    </div>
  )
}

/**
 * The quiz in the margin (05): the question's place and its pips, the question, then the five stops. See names the
 * idea it tests; Predict takes the answers (one Think again); Do is the replay set up on the stage; Watch reads its
 * number; Why is the explanation and the two ways back. The honest line at the foot.
 */
export function QuizLoop({ now, children }: PropsWithChildren<{ now: QuizNow }>) {
  const phone = useIsPhone()
  const narrated = useTeacher(s => s.on && s.voice) && canSpeak()
  const feedbackAnnouncement = narrated ? 'off' : 'polite'
  const { lesson, quiz, item, q, loop } = now
  const questionTitle = useRef<HTMLHeadingElement>(null)
  const position = `${lesson.meta.id}:${now.pos}`
  const previousPosition = useRef(position)
  useEffect(() => {
    if (previousPosition.current !== position) questionTitle.current?.focus()
    previousPosition.current = position
  }, [position])
  if (!item || !q || !loop) return <QuizDone now={now}>{children}</QuizDone>
  const idea = ideaOf(lesson, q)
  const reference = idea && ideasOf(lesson)[idea.index]
  const settled = loop.settled
  const replay = q.replay
  const evidence = visibleEvidence(q, settled)
  const recordWatch = phone ? evidence?.inspect : settled ? 'Compare your answer with the finding beneath the table.' : replay ? 'The live replay opens after your prediction.' : 'The finding opens beneath the table after you answer.'
  const options = <OptionList options={q.options} loop={loop} onPick={pick} />
  const feedback = loop.phase === 'think' ? (
    <>
      <span role="status" aria-live={feedbackAnnouncement} className="quiz-cue"><b>Think again.</b> {q.hint ?? 'Read the idea below and apply its rule to this case.'}</span>
      {reference && <details className="quiz-reference" key={item.question}>
        <summary>Revisit {reference.term.toLowerCase() === 'overview' ? lesson.meta.title : reference.term}</summary>
        <div dangerouslySetInnerHTML={{ __html: md(reference.text) }} />
      </details>}
    </>
  ) : undefined
  const why = q.explain ?? q.options[q.answer]
  const doText = evidence ? `Read the table “${evidence.title}”.` : q.partitions ? 'Apply the date range to the daily partitions.' : replay ? (settled ? replayDo(lesson, replay) : 'After you answer, you can run the replay with these settings.') : idea ? `Use idea ${idea.index + 1}, ${idea.term}, to explain your choice.` : 'Choose an answer and check the reasoning below.'
  const watchText = evidence ? recordWatch : q.partitions ? (settled ? 'Compare the skipped and scanned days in the diagram.' : 'The diagram reveals which days are scanned after your answer.') : replay ? settled ? <ReplayWatch lesson={lesson} question={item.question} /> : `${replay.metric}, marked A on the stage.` : 'Review the related idea to check which condition makes the answer hold.'
  const replaySource = settled && replay && q.evidence && (
    <details className="quiz-source" key={position}>
      <summary>Review the evidence behind this replay</summary>
      <QuizEvidence evidence={q.evidence} settled inNotes />
      <p>{q.evidence.inspect}</p>
    </details>
  )

  return (
    <div className="m-body is-quiz lesson-quiz">
      <h1 className="q-text lesson-heading" tabIndex={-1} ref={questionTitle}>{q.q}</h1>
      <header className="quiz-position">
        <p className="position">Question {item.question + 1} of {quiz.length}{item.again && ' · Retry'}</p>
        <QuizPips now={now} compact />
      </header>
      {children}
      {idea && <p className="quiz-concept">{idea.term}</p>}
      {phone && evidence && <QuizEvidence evidence={evidence} settled={settled} />}
      {feedback && <div className="quiz-feedback">{feedback}</div>}
      {settled && (
        <div className="quiz-feedback" role="status" aria-live={feedbackAnnouncement}>
          <h2>{loop.phase === 'right' ? 'Correct' : 'Why this is the answer'}</h2>
          <p>{why}</p>
        </div>
      )}
      {options}
      {!settled && <>
        {loop.phase === 'first' && <p className="quiz-instructions">Choose one answer. Your first choice counts toward the score, and you get one retry.</p>}
        {(!phone || !evidence) && (replay || q.partitions || evidence) && <p className="quiz-instructions">{evidence ? evidence.inspect : watchText}</p>}
      </>}
      {settled && <>
        {!evidence && (replay || q.partitions) && (
          <div><Button className="t44" size="s" onClick={() => {
            if (replay && !q.partitions) applyReplay(lesson, item.question)
            showLessonSection(LESSON_STAGE)
          }}>{q.partitions ? 'View the partition scan' : 'Run the replay'}</Button></div>
        )}
        <WaysBack lesson={lesson} q={q} />
        <details className="quiz-source" key={position}>
          <summary>{replay ? 'Inspect the live replay' : 'Review the evidence'}</summary>
          <p>{doText}</p>
          <p>{watchText}</p>
        </details>
        {replaySource}
      </>}
      <HonestLine quiz={quiz} tries={now.tries} retry={now.retry} />
    </div>
  )
}
