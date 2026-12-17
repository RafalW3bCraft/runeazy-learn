import type { ReactNode } from 'react'
import { ArrowRight, Check, Info } from 'lucide-react'
import type { Course, CourseQuestion, TopicItem } from '@runeazy/learn-content/course/format'
import type { Lesson } from '@runeazy/learn-engine/types'
import { Button } from '@/components/ui/button'
import { PATH } from '../../lib/path'
import type { Progress } from '../../lib/progress'
import { topicPlace, topicStepPath, type CourseAnswers } from '../../lib/courses'
import { CourseText } from './CourseText'

export interface CourseViewProps {
  course: Course
  /** The catalogue's topic, by id: undefined for one that has moved or gone. */
  lessonOf: (id: string) => Lesson | undefined
  progress: Progress
  answers: CourseAnswers
  onAnswer?: (key: string, option: number) => void
  /** What sits under the title: Save, or the studio's Back to editing. */
  actions?: ReactNode
}

/** A course as a learner takes it: who made it, then its topics and notes in order, with the teacher's questions. */
export function CourseView({ course, lessonOf, progress, answers, onAnswer, actions }: CourseViewProps) {
  return (
    <article className="mx-auto max-w-3xl space-y-6">
      <p role="note" className="flex items-start gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          Made by a teacher{course.by ? ` (${course.by})` : ''}. Not written or checked by Learn.
        </span>
      </p>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{course.title}</h1>
        {course.summary && <p className="text-muted-foreground">{course.summary}</p>}
        {actions}
      </header>
      <ol className="space-y-3">
        {course.items.map((item, i) =>
          item.kind === 'note' ? (
            <li key={i} className="rounded-lg border border-border p-4">
              <h2 className="mb-2 font-medium">{item.title}</h2>
              <CourseText markdown={item.note} />
            </li>
          ) : (
            <TopicCard key={i} index={i} item={item} lesson={lessonOf(item.topicId)} progress={progress} answers={answers} onAnswer={onAnswer} />
          ),
        )}
      </ol>
    </article>
  )
}

function TopicCard({ index, item, lesson, progress, answers, onAnswer }: { index: number; item: TopicItem; lesson: Lesson | undefined; progress: Progress; answers: CourseAnswers; onAnswer?: (key: string, option: number) => void }) {
  const place = topicPlace(item, lesson, progress)
  return (
    <li className="space-y-3 rounded-lg border border-border p-4">
      {place ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-medium">{place.title}</h2>
            <div className="flex items-center gap-3">
              <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className="block h-full bg-primary" style={{ width: `${Math.round(place.share * 100)}%` }} />
              </span>
              <span className="w-10 text-right text-sm text-muted-foreground">{place.complete ? <Check className="ml-auto size-4" aria-label="Complete" /> : `${Math.round(place.share * 100)}%`}</span>
              <Button asChild size="sm" variant={place.complete ? 'outline' : 'default'}>
                <a href={topicStepPath(item.topicId, place.steps[0])}>
                  {place.complete ? 'Review' : place.started ? 'Continue' : 'Start'} <ArrowRight aria-hidden="true" />
                </a>
              </Button>
            </div>
          </div>
          <p className="flex flex-wrap gap-2 text-sm">
            {place.steps.map((step) => (
              <a key={step} href={topicStepPath(item.topicId, step)} className="rounded-md bg-muted px-2 py-0.5 text-muted-foreground hover:text-foreground">
                {PATH[step].label}
              </a>
            ))}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          This topic has moved. <a className="underline" href="/learn">Find it in Learn</a>
        </p>
      )}
      {item.note && <CourseText markdown={item.note} />}
      {item.questions?.map((q, j) => <Question key={j} question={q} picked={answers[`${index}.${j}`]} onPick={onAnswer && ((o) => onAnswer(`${index}.${j}`, o))} />)}
    </li>
  )
}

function Question({ question, picked, onPick }: { question: CourseQuestion; picked: number | undefined; onPick?: (option: number) => void }) {
  const answered = picked !== undefined
  const right = picked === question.answer
  return (
    <fieldset className="m-0 min-w-0 space-y-2 border-0 border-t border-solid border-border p-0 pt-3">
      <legend className="float-left mb-2 w-full p-0 text-sm font-medium">{question.q}</legend>
      {question.options.map((option, k) => (
        <button
          key={k}
          type="button"
          onClick={() => onPick?.(k)}
          aria-pressed={picked === k}
          className={`block w-full rounded-md border px-3 py-2 text-left text-sm ${picked === k ? (right ? 'border-green-600 text-green-700 dark:text-green-400' : 'border-red-600 text-red-700 dark:text-red-400') : 'border-border hover:bg-muted'}`}
        >
          {option}
        </button>
      ))}
      {answered && (
        <p role="status" className="text-sm">
          {right ? 'Right.' : question.hint ? `Not quite. ${question.hint}` : 'Not quite. Try another answer.'}
          {right && question.explain ? ` ${question.explain}` : ''}
        </p>
      )}
    </fieldset>
  )
}
