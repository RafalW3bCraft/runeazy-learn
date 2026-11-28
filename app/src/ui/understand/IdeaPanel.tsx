import type { PropsWithChildren } from 'react'
import { ideasOf, learnWalks, paragraphs } from '@runeazy/learn-content/lessons/ideas'
import { md } from '../../lib/markdown'
import { outline } from '../../lib/outline'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { useExplain } from '../explain/useExplain'
import { useTopic } from '../screens/shared/topic'
import { ScaleDims } from './ScaleDims'
import { YourTurn } from './YourTurn'
import { partName } from './useUnderstand'

/** The full text of the current idea. Scene details follow the reading in 3D mode. */
export function IdeaPanel({ children }: PropsWithChildren) {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const progress = useAppStore((s) => t && s.progress[t.lesson.meta.id])
  const { showing } = useExplain()
  if (!t) return null
  const { lesson } = t
  const ideas = ideasOf(lesson)
  const at = Math.min(walk.example, ideas.length - 1)
  const idea = ideas[at]
  if (!idea) return null
  const scene = walk.overview ? 0 : walk.step
  const [lead, ...rest] = paragraphs(idea.text)
  const short = rest.length > 0 && !lead?.includes('```')
  const packets = learnWalks(lesson)[at]?.steps[scene]?.packets ?? []
  return (
    <div className="idea-reading" key={`${lesson.meta.id}/${idea.id}`}>
      <article className="idea-article" aria-labelledby="idea-title">
        <header>
          <h1 id="idea-title" className="lesson-heading">{idea.term}</h1>
        </header>
        {children}
        <div className="prose" dangerouslySetInnerHTML={{ __html: md(short ? lead : idea.text) }} />
        {short && <details className="lesson-details">
          <summary>Read the full explanation</summary>
          <div className="prose" dangerouslySetInnerHTML={{ __html: md(rest.join('\n\n')) }} />
        </details>}
      </article>
      {!showing && <>
        <ScaleDims packets={packets} nameOf={(id) => partName(t.stage, id)} />
      </>}
      <YourTurn count={outline(lesson, progress).experiments.count} what={lesson.missions.length > 0 ? 'challenge' : 'experiment'} quiz={lesson.quiz.length > 0} />
    </div>
  )
}
