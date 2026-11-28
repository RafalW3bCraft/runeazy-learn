import { getLesson } from '@runeazy/learn-content/lessons'
import { ideasOf } from '@runeazy/learn-content/lessons/ideas'
import { onScreen, useAppStore, walkNow, type AppState } from '../../store/useAppStore'
import { useExplainPref } from './ExplainBoard'
import { EXPLAINERS } from './registry'
import type { Explainer } from './types'

/**
 * "topic:idea" of the idea on screen when it has an explainer, else ''. A string, so a component can select it from
 * the store directly: the same answer is the same value, and nothing draws again for nothing.
 */
export function explainKeyNow(s: AppState): string {
  if (!onScreen(s) || s.outline || s.step !== 'idea') return ''
  const lesson = getLesson(s.lessonId)
  if (!lesson) return ''
  const idea = ideasOf(lesson)[walkNow(s).example]
  return idea && EXPLAINERS[lesson.meta.id]?.[idea.id] ? `${lesson.meta.id}:${idea.id}` : ''
}

const byKey = (key: string): Explainer | undefined => {
  const [topic, idea] = key.split(':')
  return key ? EXPLAINERS[topic]?.[idea] : undefined
}

/** The idea's explainer and whether it is the view on the stage now. */
export function useExplain(): { found?: { explainer: Explainer; key: string }; showing: boolean; diagramOnly: boolean } {
  const key = useAppStore(explainKeyNow)
  const prefersDiagram = useAppStore((s) => getLesson(s.lessonId)?.meta.ideaView === '2d')
  const view = useExplainPref((p) => p.view)
  const explainer = byKey(key)
  const diagramOnly = Boolean(explainer && (prefersDiagram || explainer.singleView || explainer.kind === 'Interactive'))
  return { found: explainer ? { explainer, key } : undefined, showing: Boolean(explainer) && (diagramOnly || view === 'explain'), diagramOnly }
}
