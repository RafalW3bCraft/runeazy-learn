import { ideaNext, messageNow } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { IdeaPanel } from '../understand/IdeaPanel'
import { MessageStrip } from '../understand/MessageStrip'
import { PhoneMessages, PhoneWords } from '../understand/PhoneUnderstand'
import { UnderstandCaption } from '../understand/UnderstandCaption'
import { afterStep, ideaAts, topicTitle } from '../understand/useUnderstand'
import { useStepNext } from './shared/stepNext'
import { useTopic } from './shared/topic'
import type { NextSpec, Screen } from './types'
import { setExplainStep, useExplainStep } from '../explain/ExplainBoard'
import { useExplain } from '../explain/useExplain'

/** Live scenes use the space below the drawing for their messages. */
function Strip() {
  return useExplain().showing ? null : <MessageStrip />
}

/**
 * Next on an idea (DESIGN.md 3): mid-scene "After message 4: scene 2 of 2" and the next scene's headline, then the
 * next idea; on an idea's last scene the next idea; after the last idea, the next step of stepOrder.
 */
function useNext(): NextSpec {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const generic = useStepNext('learn')
  const explain = useExplain()
  const xStep = useExplainStep((s) => (explain.found && s.key === explain.found.key ? s.step : 0))
  if (!t?.walkthrough) return generic
  // An explainer on the stage: Next and Back go through its steps, then on to the next idea.
  if (explain.showing && explain.found) {
    const { lesson } = t
    const ideas = ideaAts(lesson)
    const at = Math.min(walk.example, ideas.length - 1)
    const steps = explain.found.explainer.steps.length
    const key = explain.found.key
    const s = useAppStore.getState
    const after = afterStep(lesson, 'learn')
    const position = [topicTitle(lesson), `Idea ${at + 1} of ${ideas.length}`, `Step ${xStep + 1} of ${steps}`]
    const nextIdea = ideas[at + 1]
    const next: NextSpec['next'] =
      xStep < steps - 1
        ? { small: 'Next', large: `Step ${xStep + 2} of ${steps}`, onClick: () => setExplainStep(key, xStep + 1) }
        : nextIdea
          ? { small: `Next: idea ${at + 2} of ${ideas.length}`, large: nextIdea.term, onClick: () => s().ideaGoto(at + 1) }
          : { small: after.small, large: after.large, onClick: after.go }
    const back: NextSpec['back'] = xStep > 0 ? { label: 'Back', onClick: () => setExplainStep(key, xStep - 1) } : at > 0 ? { label: 'Back', onClick: () => s().ideaGoto(at - 1) } : generic.back
    const then: NextSpec['then'] = xStep < steps - 1 ? (nextIdea ? { lead: `Idea ${at + 2} of ${ideas.length}:`, rest: nextIdea.term } : undefined) : undefined
    return { position, back, next, then }
  }
  const { lesson } = t
  const ideas = ideaAts(lesson)
  const at = Math.min(walk.example, ideas.length - 1)
  const scenes = ideas[at]?.scenes ?? []
  const scene = walk.overview ? 0 : walk.step
  const after = afterStep(lesson, 'learn')
  const r = ideaNext(ideas, at, walk, after)
  const s = useAppStore.getState
  const now = messageNow(walk)
  const count = scenes[scene]?.messages ?? 0
  const positionInCaption = [`Idea ${at + 1} of ${ideas.length}`, `Scene ${scene + 1} of ${scenes.length}`]
  const position = [topicTitle(lesson), ...positionInCaption]
  if (now >= 0 && count > 0) position.push(`Message ${now + 1} of ${count}`)
  const go = r.go
  const onClick = go.to === 'step' ? () => s().walkGoto(go.step) : go.to === 'item' ? () => s().ideaGoto(go.item) : after.go
  const back: NextSpec['back'] =
    scene > 0 ? { label: 'Back', onClick: () => s().walkGoto(scene - 1) } : at > 0 ? { label: 'Back', onClick: () => s().ideaGoto(at - 1) } : generic.back
  return { position, positionInCaption, back, next: { small: r.small, large: r.large, onClick }, then: r.then }
}

const IdeaScreen: Screen = {
  kind: 'narrated',
  sequence: true,
  Caption: UnderstandCaption,
  Margin: IdeaPanel,
  Strip,
  useNext,
  regions: { strip: 'is-walk' },
  labels: { stage: 'The scene', margin: 'The idea' },
  phone: { Words: PhoneWords, Controls: PhoneMessages },
}
export default IdeaScreen
