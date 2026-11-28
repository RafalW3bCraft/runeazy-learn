import { useEffect, useState } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { KindView } from './kinds'
import type { HookSpec } from '@runeazy/learn-content/lessons/explain/hook'

/** How long each step of a hook stays: time to read its line, and a beat to see the picture change. */
const hold = (say: string) => Math.max(2800, say.split(/\s+/).length * 300 + 1400)
/** The pause on the last step before the hook plays again from the top. */
const AT_END = 2600

/**
 * A topic's hook on its home page: the puzzle question, and its picture playing on a loop with one line under it.
 * It pauses while pointed at, so the line can be read; the page around it (a button) starts the topic.
 */
export function HookPlayer({ hook }: { hook: HookSpec }) {
  const [step, setStep] = useState(0)
  const [paused, setPaused] = useState(false)
  const last = hook.steps.length - 1
  useEffect(() => setStep(0), [hook])
  useEffect(() => {
    if (paused) return
    const t = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), step >= last ? hold(hook.steps[step].say) + AT_END : hold(hook.steps[step].say))
    return () => clearTimeout(t)
  }, [step, paused, last, hook])
  return (
    <span className="hook" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)}>
      <span className="hook-q">
        <small>The puzzle</small>
        <b>{hook.question}</b>
      </span>
      <span className="hook-pic" aria-hidden>
        <KindView spec={hook} step={step} />
      </span>
      <span className="hook-line" aria-live="off">
        <span className="hook-dots" aria-hidden>
          {hook.steps.map((_, i) => (
            <i key={i} className={cls(i === step && 'is-now', i < step && 'is-past')} />
          ))}
        </span>
        <span key={step} className="hook-say">
          {hook.steps[step].say}
        </span>
      </span>
    </span>
  )
}
