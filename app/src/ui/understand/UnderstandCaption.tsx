import { guidedWalkWords } from '@runeazy/learn-engine/lib/loop'
import { Caption } from '../frame/Caption'
import { ideasOf, monoPieces } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { useTopic } from '../screens/shared/topic'
import { exampleOrder, KIND_WORD } from './useUnderstand'

/** A sentence with its numbers in mono (the caption's evidence: "about <b>50 ms</b>"). */
export function Mono({ text }: { text: string }) {
  return (
    <>
      {monoPieces(text).map((p, i) => (p.mono ? <b key={i}>{p.text}</b> : p.text))}
    </>
  )
}

/** What the caption says on an idea or an example, worked out from where the stage is. */
export function useCaptionWords(): { kicker: string; claim: string; evidence: string } | undefined {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const step = useAppStore((s) => s.step)
  if (!t?.walkthrough) return undefined
  const w = t.walkthrough
  const s = walk.overview ? undefined : w.steps[walk.step]
  if (step === 'idea') {
    const n = ideasOf(t.lesson).length
    const scene = s ?? w.steps[0]
    return {
      kicker: `Idea ${walk.example + 1} of ${n}, ${w.title} · Scene ${walk.overview ? 1 : walk.step + 1} of ${w.steps.length}`,
      claim: scene?.title ?? w.title,
      evidence: scene?.subtitle ?? '',
    }
  }
  const { order } = exampleOrder(t.lesson, walk.example)
  const kind = KIND_WORD[w.kind ?? 'normal']
  const head = `Example ${walk.example + 1} of ${order.length}${kind ? `, ${kind.toLowerCase()}` : ''}`
  return {
    kicker: s ? `${head} · Step ${walk.step + 1} of ${w.steps.length}` : head,
    claim: s ? s.title : w.title,
    evidence: s ? s.subtitle : w.summary,
  }
}

/**
 * The caption over the drawing (02, 10): the kicker ("Idea 1 of 6, Overview · Scene 1 of 2"), the scene's headline
 * as the claim, and its sentence as the evidence, numbers in mono. The text is the lesson's, exactly.
 */
export function UnderstandCaption() {
  const c = useCaptionWords()
  if (!c) return null
  return <Caption kicker={c.kicker} claim={c.claim} evidence={c.evidence ? <Mono text={guidedWalkWords(c.evidence)} /> : undefined} />
}
