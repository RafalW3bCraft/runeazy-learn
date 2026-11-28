import { exampleNext } from '@runeazy/learn-content/lessons/ideas'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { ExampleStep } from '../understand/ExampleStep'
import { MessageStrip } from '../understand/MessageStrip'
import { PhoneMessages, PhoneWords } from '../understand/PhoneUnderstand'
import { UnderstandCaption } from '../understand/UnderstandCaption'
import { afterStep, exampleOrder, topicTitle } from '../understand/useUnderstand'
import { useStepNext } from './shared/stepNext'
import { useTopic } from './shared/topic'
import type { NextSpec, Screen } from './types'

/** The strip of an example step (10): the step's messages, then the transport; [ and ] go a step back or on. */
function Strip() {
  return <MessageStrip />
}

/**
 * Next on an example (DESIGN.md 3): "Next: Step 3 of 6" and that step's title, then the step after it; on the last
 * step the next example in the order of the defaults; after the last example, the next step of stepOrder.
 */
function useNext(): NextSpec {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const generic = useStepNext('watch')
  if (!t?.walkthrough) return generic
  const { lesson } = t
  const w = t.walkthrough
  const { order, k } = exampleOrder(lesson, walk.example)
  const after = afterStep(lesson, 'watch')
  const r = exampleNext(
    w.steps.map((st) => st.title),
    walk,
    order.map((o) => o.example.title),
    k,
    after,
  )
  const s = useAppStore.getState
  // The example by its own number, not a title cut at its comma ("One key expires" read as an item of its own).
  const example = `Example ${walk.example + 1} of ${order.length}`
  const step = `Step ${walk.step + 1} of ${w.steps.length}`
  const positionInCaption = walk.overview ? [example] : [example, step]
  const position = [topicTitle(lesson), 'Examples', example, walk.overview ? 'Overview' : step]
  const go = r.go
  const onClick = go.to === 'step' ? () => s().walkGoto(go.step) : go.to === 'item' ? () => s().walkExample(order[go.item].index) : after.go
  const back: NextSpec['back'] = !walk.overview
    ? { label: 'Back', onClick: () => (walk.step > 0 ? s().walkGoto(walk.step - 1) : s().walkOverview()) }
    : k > 0
      ? { label: 'Back', onClick: () => s().walkExample(order[k - 1].index) }
      : generic.back
  return { position, positionInCaption, back, next: { small: r.small, large: r.large, onClick }, then: r.then }
}

const ExamplesScreen: Screen = {
  kind: 'narrated',
  sequence: true,
  Caption: UnderstandCaption,
  Margin: ExampleStep,
  Strip,
  useNext,
  regions: { strip: 'is-walk' },
  labels: { stage: 'The example', margin: 'The step', strip: 'The messages of this step' },
  phone: { Words: PhoneWords, Controls: PhoneMessages },
}
export default ExamplesScreen
