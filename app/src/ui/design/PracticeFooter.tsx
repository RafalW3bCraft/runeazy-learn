import { Check } from 'lucide-react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { PRACTICE, PRACTICE_ORDER, practiceDone, practiceStep, type PracticeStep } from '../../lib/design'
import { useCanvas } from './canvasStore'

/** Takes you to where a practice step is done: the feature field, the starters or the strip, the Link tool. */
export function doStep(step: PracticeStep) {
  const c = useCanvas.getState()
  if (step === 'features') return document.querySelector<HTMLInputElement>('[aria-label="Add to What it must do"]')?.focus()
  if (step === 'draw') return document.querySelector<HTMLButtonElement>('.design-start, .design-palette .pcard')?.focus()
  if (step === 'link') {
    if (c.design.parts.length < 2) return document.querySelector<HTMLButtonElement>('.design-palette .pcard')?.focus()
    c.select(c.design.parts[0]?.id ?? null)
    return c.setLinking(true)
  }
}

/**
 * The canvas's corner, in the title block's place: interview practice as a checklist. Each step is ticked when it is
 * done and takes you to it; the one to do now is marked; the last is the question the drawing should answer.
 */
export function PracticeFooter() {
  const design = useCanvas((s) => s.design)
  const done = practiceDone(design)
  const now = practiceStep(design)
  const count = PRACTICE_ORDER.filter((k) => done[k]).length
  return (
    <footer className="tblock practice" aria-label="Interview practice">
      <p className="pr-h">
        <b>Interview practice</b>
        <span>{count} of 3 done</span>
      </p>
      <ol className="pr-steps">
        {PRACTICE_ORDER.map((k) => {
          const step = PRACTICE[k]
          const talk = k === 'talk'
          return (
            <li key={k}>
              <button
                type="button"
                className={cls('pr-step', done[k] && 'is-done', now === k && 'is-now', talk && 'is-talk')}
                aria-current={now === k ? 'step' : undefined}
                title={step.large}
                disabled={talk}
                onClick={() => doStep(k)}
              >
                <span className="pr-n" aria-hidden>
                  {done[k] ? <Check className="ic is-s" /> : step.n}
                </span>
                <span className="pr-t">
                  {step.small}
                  {now === k && <small>{step.large}</small>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </footer>
  )
}
