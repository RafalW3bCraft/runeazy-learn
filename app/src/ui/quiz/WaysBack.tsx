import { FlaskConical, Play } from 'lucide-react'
import type { Lesson, QuizQuestion } from '@runeazy/learn-engine/types'
import { doItYourself, ideaOf } from '../../lib/quizLoop'
import { useAppStore } from '../../store/useAppStore'

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Why's two ways back (margin.css .ways): Look again at the idea the question tests, and Do it yourself, the
 * experiment on Try it. The full idea remains available after the learner answers.
 */
export function WaysBack({ lesson, q }: { lesson: Lesson; q: QuizQuestion }) {
  const idea = ideaOf(lesson, q)
  const yours = doItYourself(lesson, q)
  if (!idea && !yours) return null
  const id = lesson.meta.id
  const s = useAppStore.getState
  return (
    <div className="ways">
      {idea && (
        <button type="button" className="btn" onClick={() => s().navigate({ lessonId: id, path: 'learn', example: idea.id })}>
          <Play className="ic is-s" aria-hidden />
          <span>
            Look again: idea {idea.index + 1}, {idea.term}
            {idea.scenes > 0 && (
              <small>
                {plural(idea.scenes, 'scene', 'scenes')}, {plural(idea.messages, 'message', 'messages')}
              </small>
            )}
          </span>
        </button>
      )}
      {yours && (
        <button
          type="button"
          className="btn"
          onClick={() => {
            s().navigate({ lessonId: id, path: 'try' })
            s().pickExperiment(yours.experiment)
          }}
        >
          <FlaskConical className="ic is-s" aria-hidden />
          <span>
            Do it yourself: experiment {yours.experiment + 1}
            {yours.say && <small>{yours.say}</small>}
          </span>
        </button>
      )}
    </div>
  )
}
