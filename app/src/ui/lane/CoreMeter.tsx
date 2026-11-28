import type { Outline } from '../../lib/outline'

/**
 * The core meter at the right of the lane: "Core steps" (underlined, as core steps are), one 6 px bar in three
 * lengths (ideas, experiments, questions) filled as far as done, "7 of 15 done, about 7 min left". The minutes drop
 * in a laptop window; the count stays.
 */
export function CoreMeter({ outline }: { outline: Outline }) {
  const parts = [outline.ideas, outline.experiments, outline.quiz]
  const { count, done, left } = outline.core
  return (
    <div className="core-m" title="A topic is done when its core is done: every idea, every experiment and the quiz">
      <span className="cm-k">
        <u>Core</u> steps
      </span>
      <span className="cm-bar" aria-hidden>
        {parts.map((p, i) => (
          <i key={i} style={{ ['--n' as string]: Math.max(1, p.count), ['--d' as string]: p.done }} />
        ))}
      </span>
      <span className="cm-v">
        <b>
          {done} of {count}
        </b>{' '}
        done
        {left > 0 && <span className="cm-left">, about {left} min left</span>}
      </span>
    </div>
  )
}
