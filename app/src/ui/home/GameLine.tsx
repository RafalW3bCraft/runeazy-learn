import { Flame } from 'lucide-react'
import { useMemo, useState } from 'react'
import { DAILY_GOAL, dayKey, streakOf } from '../../lib/game'
import { useAppStore } from '../../store/useAppStore'
import { ProgressSheet } from '../ProgressSheet'

/**
 * The streak line at the foot of "you" (01): days in a row, today's points of the daily goal, and the way to the
 * progress sheet (streak, points and badges).
 */
export function GameLine() {
  const days = useAppStore((s) => s.game.days)
  const { streak, today } = useMemo(() => ({ streak: streakOf(days, new Date()), today: days[dayKey(new Date())] ?? 0 }), [days])
  const [open, setOpen] = useState(false)
  return (
    <>
      <p className="game">
        <span>
          <Flame className="ic is-s" aria-hidden />
        </span>
        <span>
          {streak > 0 ? (
            <>
              <b>
                {streak} {streak === 1 ? 'day' : 'days'}
              </b>{' '}
              in a row
            </>
          ) : (
            'No streak yet'
          )}
        </span>
        <span>
          Today{' '}
          <b>
            {Math.min(today, DAILY_GOAL)} of {DAILY_GOAL}
          </b>{' '}
          points
        </span>
        <button type="button" className="lnk" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Streak, points and badges
        </button>
      </p>
      {open && <ProgressSheet onClose={() => setOpen(false)} />}
    </>
  )
}
