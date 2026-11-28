import { cls } from '@runeazy/learn-engine/lib/cls'

/**
 * The steps of a walk or of an Inside view in the strip (15, 04): numbered balloons joined by lines, done ones in ink,
 * the current one in the highlighter with its title beside it, the ones to come dashed. Each balloon goes to its step.
 * `at` is -1 before the first step (a real system's overview).
 */
export function StepSeq({ titles, at, onGo, label }: { titles: string[]; at: number; onGo: (step: number) => void; label: string }) {
  return (
    <>
    <ol className="seq is-steps" aria-label={label}>
      {titles.map((title, i) => {
        const state = i < at ? 'done' : i === at ? 'here' : 'todo'
        return (
          <li key={i} className={cls('seq-i', `is-${state}`, state === 'here' ? 'is-wide' : 'is-num')} title={`Step ${i + 1}: ${title}`}>
            <button
              type="button"
              className={cls('bal', 'dp-bal', state === 'done' && 'is-done', state === 'here' && 'is-on', state === 'todo' && 'is-todo')}
              aria-current={state === 'here' ? 'step' : undefined}
              aria-label={`Step ${i + 1}: ${title}`}
              onClick={() => onGo(i)}
            >
              {i + 1}
            </button>
            <span className="lab">{state === 'here' ? title : ''}</span>
          </li>
        )
      })}
    </ol>
    {/* On the phone the balloons stand alone and the current step's name has its own line (phone.css). */}
    {at >= 0 && titles[at] && (
      <p className="seq-name" aria-hidden>
        <b>Step {at + 1}</b> {titles[at]}
      </p>
    )}
    </>
  )
}
