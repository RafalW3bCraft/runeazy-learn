import { Check } from 'lucide-react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { PATH, type PathStep } from '../../lib/path'

/** How far a step is: its items and how many are done. */
export interface StepCount {
  count: number
  done: number
}

/** What a screen reader hears for a step tab: "Try it: 1 of 5 done, part of the core". */
export function stepLabel(step: PathStep, { count, done }: StepCount, core: boolean): string {
  const how = count > 0 && done >= count ? 'done' : done === 0 && count <= 1 ? 'not started' : `${done} of ${count} done`
  return `${PATH[step].label}: ${how}${core ? ', part of the core' : ''}`
}

/**
 * One step of the lane: its name, one dash per item filled when done (never a fraction, so it is not read as a
 * position), a tick when the step is complete, underlined when it is a core step, on the highlighter when here.
 */
export function StepTab({ step, count, here, core, href, onGo }: { step: PathStep; count: StepCount; here: boolean; core: boolean; href: string; onGo: () => void }) {
  const complete = count.count > 0 && count.done >= count.count
  return (
    <a
      className={cls('step', here && 'is-here', core && 'is-core')}
      href={href}
      aria-current={here ? 'step' : undefined}
      aria-label={stepLabel(step, count, core)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
        e.preventDefault()
        onGo()
      }}
    >
      {complete && <Check className="ic" aria-hidden />}
      <span className="lb">{PATH[step].label}</span>
      {!complete && count.count > 1 && (
        <span className="sdash" aria-hidden>
          {Array.from({ length: count.count }, (_, i) => (
            <i key={i} className={i < count.done ? 'f' : undefined} />
          ))}
        </span>
      )}
    </a>
  )
}
