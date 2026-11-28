import type { PropsWithChildren } from 'react'
import { courseTopic } from '../../lib/course'
import { realSystem, companyKey } from '../../lib/realWorld'
import { useAppStore, walkNow } from '../../store/useAppStore'
import { RealSystemPanel } from '../deeper/RealSystemPanel'
import { realShortName } from '../deeper/realText'
import { StepSeq } from '../deeper/StepSeq'
import { Caption } from '../frame/Caption'
import { useStepNext } from './shared/stepNext'
import { useTopic } from './shared/topic'
import type { NextSpec, Screen } from './types'

/** The open topic, its real system, the walk through it and where the learner is in the walk (`at` is -1 on the overview). */
function useReal() {
  const t = useTopic()
  const walk = useAppStore(walkNow)
  const real = t?.lesson.real
  const walkthrough = t?.walkthrough
  const at = walkthrough && !walk.overview ? walk.step : -1
  const step = walkthrough && at >= 0 ? walkthrough.steps[at] : undefined
  const short = t ? realSystem(t.lesson.meta.id)?.short : undefined
  return { t, walk, real, walkthrough, at, step, short }
}

/** "Real system · Facebook, Memcache, now at Meta · Step 3 of 7", the step's title, and its subtitle. */
function RealCaption() {
  const { real, walkthrough, at, step } = useReal()
  if (!real) return null
  if (step && walkthrough)
    return <Caption kicker={`Real system · ${companyKey(real.company)}, ${real.system} · Step ${at + 1} of ${walkthrough.steps.length}`} claim={step.title} evidence={step.subtitle} />
  // Before the walk: the system itself, and the walk it is about to take.
  return <Caption kicker={`Real system · ${companyKey(real.company)}${real.asOf ? `, ${real.asOf}` : ''}`} claim={real.system} evidence={walkthrough?.title ?? real.headline} />
}

function Margin({ children }: PropsWithChildren) {
  const { t, at, step } = useReal()
  if (!t) return null
  return <RealSystemPanel lesson={t.lesson} step={step} stepAt={at >= 0 ? at : undefined}>{children}</RealSystemPanel>
}

/** The strip (15): the walk's steps as balloons, the walk's name, and the transport. */
function Strip() {
  const { walkthrough, at } = useReal()
  if (!walkthrough) return null
  return (
    <>
      <StepSeq titles={walkthrough.steps.map((x) => x.title)} at={at} onGo={(i) => useAppStore.getState().walkGoto(i)} label="Steps of the walk" />
      <p className="touches">
        <b>The walk</b>
        <span>{walkthrough.title}</span>
      </p>
    </>
  )
}

/**
 * Next on the Real system (DESIGN.md 3): the walk's next step ("Next: Step 4 of 7 · The web server fills the cache",
 * then "Step 5 of 7: The next read is a cache hit"); after its last step, the next step of the topic.
 */
function useRealNext(): NextSpec {
  const base = useStepNext('real')
  const { t, real, walkthrough, at, step, short } = useReal()
  if (!t || !walkthrough) return base
  const title = courseTopic(t.lesson.meta.id)?.title ?? t.lesson.meta.title
  const n = walkthrough.steps.length
  const s = useAppStore.getState
  const stepLabel = `Step ${at + 1} of ${n}`
  const position = [title, 'Real system', ...(real ? [realShortName(real.company, short ?? real.system)] : []), ...(at >= 0 ? [stepLabel] : [])]
  const positionInCaption = real && step ? [stepLabel] : undefined
  const back: NextSpec['back'] = at > 0 ? { label: 'Back', onClick: () => s().walkGoto(at - 1) } : at === 0 ? { label: 'Back', onClick: () => s().walkOverview() } : base.back
  if (at >= n - 1) return { ...base, position, positionInCaption, back }
  const after = walkthrough.steps[at + 2]
  return {
    position,
    positionInCaption,
    back,
    next: { small: `Next: Step ${at + 2} of ${n}`, large: walkthrough.steps[at + 1].title, onClick: () => s().walkGoto(at + 1) },
    then: after ? { lead: `Step ${at + 3} of ${n}:`, rest: after.title } : { lead: base.next.large },
  }
}

const RealScreen: Screen = {
  kind: 'narrated',
  sequence: true,
  Caption: RealCaption,
  Margin,
  Strip,
  useNext: useRealNext,
  regions: { strip: 'is-walk' },
  labels: { stage: 'The real system', margin: 'The real system', strip: 'The walk through this system' },
}
export default RealScreen
