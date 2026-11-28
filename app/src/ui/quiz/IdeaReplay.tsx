import type { Lesson, QuizQuestion, WalkPacket } from '@runeazy/learn-engine/types'
import { ideasOf, learnWalks } from '@runeazy/learn-content/lessons/ideas'
import { ideaOf } from '../../lib/quizLoop'
import { Caption } from '../frame/Caption'

/** One message of an idea's scene: the scene (step) it belongs to and the message. */
export interface IdeaMessage {
  step: number
  packet: WalkPacket
}

/** The idea a question tests, as the strip plays it: its scenes and its messages in order. */
function ideaMessages(lesson: Lesson, q: QuizQuestion | undefined) {
  const idea = ideaOf(lesson, q)
  if (!idea) return undefined
  const walk = learnWalks(lesson)[idea.index]
  const messages: IdeaMessage[] = (walk?.steps ?? []).flatMap((s, step) => (s.packets ?? []).map((packet) => ({ step, packet })))
  return { idea, of: ideasOf(lesson).length, walk, messages }
}


export function IdeaReplay({ lesson, q }: { lesson: Lesson; q: QuizQuestion }) {
  const related = ideaMessages(lesson, q)
  if (!related?.messages.length) return null
  return (
    <details className="quiz-source">
      <summary>Messages from {related.idea.term}</summary>
      <ol>
        {related.messages.map(({ packet }, index) => <li key={index}>{packet.info}</li>)}
      </ol>
    </details>
  )
}

/** The visual for this question uses the related idea's scene. */
export function IdeaCaption({ lesson, q }: { lesson: Lesson; q: QuizQuestion }) {
  const play = ideaMessages(lesson, q)
  if (!play) return <Caption claim="System diagram" />
  const first = play.messages[0]
  const scene = play.walk?.steps[first?.step ?? 0]
  const kicker = `Related idea ${play.idea.index + 1} of ${play.of} · ${play.idea.term}`
  return <Caption kicker={kicker} claim={scene?.title ?? play.idea.term} evidence={scene?.subtitle || undefined} />
}
