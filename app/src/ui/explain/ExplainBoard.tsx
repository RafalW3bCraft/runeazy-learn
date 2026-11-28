import { useEffect, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Explainer } from './types'
import { useAppStore } from '../../store/useAppStore'

/** Explain or 3D on an idea that has an explainer: the learner's last choice, Explain first. */
export const useExplainPref = create<{ view: 'explain' | '3d' }>(() => ({ view: 'explain' }))

/**
 * Where the learner is in the explainer on the stage: its key ("topic:idea") and step. Shared, so the margin's list
 * of ideas and the title block's Next follow the picture. Another idea starts at its first step.
 */
export const useExplainStep = create<{ key: string; step: number }>(() => ({ key: '', step: 0 }))

export function setExplainStep(key: string, step: number) {
  useExplainStep.setState({ key, step })
}

export function ExplainBoard({ explainer, ideaKey, tools }: { explainer: Explainer; ideaKey: string; tools?: ReactNode }) {
  const last = explainer.steps.length - 1
  const step = useExplainStep(s => s.key === ideaKey ? Math.min(s.step, last) : 0)
  // Reaching the last step is seeing the idea through: it counts as done, as its 3D scene played to the end would.
  useEffect(() => {
    if (step < last) return
    const [lessonId, ideaId] = ideaKey.split(':')
    if (lessonId && ideaId) useAppStore.getState().ideaExplained(lessonId, ideaId)
  }, [step, last, ideaKey])
  const { View } = explainer
  const storyboard = explainer.kind === 'Interactive'
  return (
    <div className={storyboard ? 'xb is-visual-story' : 'xb'}>
      <div className="xb-head">
        <h1 className="lesson-heading">{explainer.title}</h1>
        {!storyboard && <span className="xb-kind">{explainer.kind}</span>}
        {tools}
      </div>
      <div className="xb-pic">
        <View step={step} />
      </div>
      <div className="xb-foot">
        <p className="xb-cap" aria-live="polite">
          <span className="xb-no">
            {step + 1} / {last + 1}
          </span>
          {explainer.steps[step]}
        </p>
      </div>
    </div>
  )
}
