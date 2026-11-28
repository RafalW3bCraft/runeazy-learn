import { Fragment, type PropsWithChildren, type ReactNode } from 'react'
import { courseTopic } from '../../lib/course'
import { plain } from '@runeazy/learn-engine/lib/text'
import { linesName } from '../../lib/touches'
import { insideNow, useAppStore } from '../../store/useAppStore'
import { CodePanel, GuessSwitch } from '../deeper/CodePanel'
import { InsideBoards } from '../deeper/InsideBoards'
import { InsideKey } from '../deeper/InsideKey'
import { StepSeq } from '../deeper/StepSeq'
import { Touches } from '../deeper/Touches'
import { Caption } from '../frame/Caption'
import { useStepNext } from './shared/stepNext'
import { useTopic } from './shared/topic'
import type { NextSpec, Screen } from './types'

/** A step's words for the caption: code in mono (`GET product:42`), the bold marks of the markdown dropped. */
function captionWords(text: string): ReactNode {
  return text
    .replace(/\*\*|__/g, '')
    .split(/`([^`]+)`/)
    .map((part, i) => (i % 2 ? <b key={i}>{part}</b> : <Fragment key={i}>{part}</Fragment>))
}

/** The open view, where the learner is in it, and the name of the part it is inside. */
function useView() {
  const t = useTopic()
  const at = useAppStore(insideNow)
  const view = t?.view
  const part = view ? plain(t.lesson.scene.nodes.find((n) => n.id === view.part)?.label ?? view.part) : ''
  return { t, at, view, part }
}

/** The current step's title and explanation, followed by its position and code lines. */
function InsideCaption() {
  const { at, view, part } = useView()
  if (!view) return null
  const step = view.steps[at.step]
  const lines = linesName(step)
  return (
    <Caption
      claim={step?.title ?? view.title}
      evidence={step ? captionWords(step.text) : view.summary}
      kicker={`Inside the ${part} · Step ${at.step + 1} of ${view.steps.length}${lines ? `, code ${lines.toLowerCase()}` : ''}`}
    />
  )
}

function Stage() {
  const { t, at, view } = useView()
  if (!t || !view) return null
  return <InsideBoards lesson={t.lesson} view={view} at={at.step} />
}

/** The margin (04): View 1 of 5 with its pips, the views, the code with its lit line, and the guess switch. */
function Margin({ children }: PropsWithChildren) {
  const { t, at, view } = useView()
  if (!t || !view) return null
  const reference = view.code ? (
    <>
      <CodePanel view={view} at={at.step} />
      <GuessSwitch />
    </>
  ) : view.real && (
    <section className="inside-source">
      <a href={view.real.url} target="_blank" rel="noopener noreferrer">{view.real.label}</a>
      <p>{view.real.text}</p>
    </section>
  )
  return (
    <>
      <div className="m-body dp-inside">
        <h2 className="lesson-heading">{view.title}</h2>
        {children}
        <p className="m-lead">{view.summary}</p>
        {reference && <details className="lesson-details">
          <summary>{view.code ? 'Read the code for this view' : 'Read the source for this view'}</summary>
          {reference}
        </details>}
      </div>
    </>
  )
}

/** The strip (04): the steps as balloons, what the step's line touches, and the transport. */
function Strip() {
  const { at, view } = useView()
  const goto = useAppStore((s) => s.insideGoto)
  if (!view) return null
  return (
    <>
      <StepSeq titles={view.steps.map((s) => s.title)} at={at.step} onGo={(i) => goto(i)} label="Steps of this view" />
      <Touches view={view} at={at.step} />
      {view.code && <GuessSwitch inStrip />}
    </>
  )
}

/**
 * Next on Inside (DESIGN.md 3): the next step of the view ("Next: Step 4 of 8 · Miss: read the database", then
 * "Step 5 of 8: Fill the cache, with an expiry"); after a view's last step, the next view; after the last view, the
 * next step of the topic.
 */
function useInsideNext(): NextSpec {
  const base = useStepNext('inside')
  const { t, at, view } = useView()
  if (!t || !view) return base
  const views = t.lesson.inside ?? []
  const goto = useAppStore.getState().insideGoto
  const title = courseTopic(t.lesson.meta.id)?.title ?? t.lesson.meta.title
  const n = view.steps.length
  const position = [title, 'Inside', `View ${at.view + 1} of ${views.length}`, `Step ${at.step + 1} of ${n}`]
  const prevView = views[at.view - 1]
  const back: NextSpec['back'] =
    at.step > 0
      ? { label: 'Back', onClick: () => goto(at.step - 1) }
      : prevView
        ? { label: 'Back', onClick: () => goto(prevView.steps.length - 1, at.view - 1) }
        : base.back
  const nextView = views[at.view + 1]
  if (at.step < n - 1) {
    const after = view.steps[at.step + 2]
    const then: NextSpec['then'] = after
      ? { lead: `Step ${at.step + 3} of ${n}:`, rest: after.title }
      : nextView
        ? { lead: `View ${at.view + 2} of ${views.length}:`, rest: nextView.title }
        : { lead: base.next.large }
    return { position, back, next: { small: `Next: Step ${at.step + 2} of ${n}`, large: view.steps[at.step + 1].title, onClick: () => goto(at.step + 1) }, then }
  }
  if (nextView) {
    const later = views[at.view + 2]
    return {
      position,
      back,
      next: { small: `Next: View ${at.view + 2} of ${views.length}`, large: nextView.title, onClick: () => goto(0, at.view + 1) },
      then: later ? { lead: `View ${at.view + 3} of ${views.length}:`, rest: later.title } : { lead: base.next.large },
    }
  }
  return { ...base, position, back }
}

const InsideScreen: Screen = {
  kind: 'narrated',
  Caption: InsideCaption,
  Stage,
  Key: InsideKey,
  Margin,
  Strip,
  useNext: useInsideNext,
  regions: { strip: 'is-walk' },
  labels: { stage: 'Inside the part', margin: 'The view and its code', strip: 'What is happening now' },
}
export default InsideScreen
