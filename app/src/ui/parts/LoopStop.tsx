import { Check, CircleHelp, Eye, Hand, Lightbulb, type LucideIcon } from 'lucide-react'
import { Fragment } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'

/** The five stops of the loop, in order (DESIGN.md 1): See, Predict, Do, Watch, Why. */
export const STOPS = ['See', 'Predict', 'Do', 'Watch', 'Why'] as const
export type Stop = (typeof STOPS)[number]

/** Each stop's own icon, the same as the loop down the margin draws (DESIGN.md 7: icons, not numbers). */
export const STOP_ICON: Record<Stop, LucideIcon> = { See: Eye, Predict: CircleHelp, Do: Hand, Watch: Eye, Why: Lightbulb }

/**
 * The loop in one line (catalogue.css .stops): the stops before `here` done (an ink tick), `here` on the
 * highlighter with its icon, the rest to come (dashed, with their icons). The same on home, the phone, the landing
 * page and in Workbench at 1280. `here` past the last stop draws all five done.
 */
export function LoopStop({ here, label = 'See, Predict, Do, Watch, Why', className }: { here: Stop | 'done'; label?: string; className?: string }) {
  const at = here === 'done' ? STOPS.length : STOPS.indexOf(here)
  return (
    <div className={cls('stops', className)} aria-label={label}>
      {STOPS.map((stop, i) => {
        const Icon = STOP_ICON[stop]
        return (
          <Fragment key={stop}>
            {i < at ? (
              <span>
                <span className="bal is-done">
                  <Check className="ic" aria-hidden />
                </span>
                {stop}
              </span>
            ) : i === at ? (
              <span className="is-here" aria-current="step">
                <span className="bal is-on">
                  <Icon className="ic" aria-hidden />
                </span>
                <b>{stop}</b>
              </span>
            ) : (
              <span className="is-todo">
                <span className="bal is-todo">
                  <Icon className="ic" aria-hidden />
                </span>
                {stop}
              </span>
            )}
            {i < STOPS.length - 1 && <i className={cls('dash', i < at && 'is-done')} />}
          </Fragment>
        )
      })}
    </div>
  )
}
