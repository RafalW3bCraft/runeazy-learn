import { useMemo } from 'react'
import { Award, Check, Flame, List, Lock, Swords, Target, Volume2, VolumeX } from 'lucide-react'
import { BOSS_PASS } from '../lib/game'
import { Button } from './parts/Button'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { DAILY_GOAL, dayKey, weekOf } from '../lib/game'
import { player } from '../lib/gameFacts'
import { useAppStore } from '../store/useAppStore'

/**
 * The player card (the progress sheet, opened by the bar's progress ring): points and the level they make, today's
 * points against the daily goal and the week, how far each part of a system is, the boss round, every badge
 * (won or still to win, with how far along), and the sound switch.
 */
export function PlayerCard({ total, onTopics, onClose }: { total: number; onTopics?: () => void; onClose: () => void }) {
  const progress = useAppStore((s) => s.progress)
  const game = useAppStore((s) => s.game)
  const setSound = useAppStore((s) => s.setSound)
  const setBoss = useAppStore((s) => s.setBoss)
  const { facts, level, badges } = useMemo(() => player(progress, game), [progress, game])
  const today = game.days[dayKey(new Date())] ?? 0
  const week = weekOf(game.days, new Date())
  const won = badges.filter((b) => b.earned).length
  const best = game.boss.course
  return (
    <div className="pg" aria-label="Your progress">
      <section className="pg-level" aria-label="Points and level">
        <span className="pg-badge" aria-label={`Level ${level.level}`}>
          {level.level}
        </span>
        <b>
          Level {level.level}, {level.title}
        </b>
        <small>
          <span className="pg-num">{facts.points}</span> points · {level.need - level.into} more to level {level.level + 1}
        </small>
        <span className="pg-bar" style={{ gridColumn: '1 / -1' }} role="img" aria-label={`${level.into} of ${level.need} points to the next level`}>
          <i style={{ width: `${level.share * 100}%` }} />
        </span>
      </section>

      <div className="pg-row">
        <section className="pg-card" aria-label="Today">
          <span className="pg-h">
            <Target className="ic is-s" aria-hidden />
            Today
            <span>{today >= DAILY_GOAL ? 'goal done' : `goal ${DAILY_GOAL} points`}</span>
          </span>
          <span>
            <b className="pg-num">{today}</b> of {DAILY_GOAL} points
          </span>
          <span className="pg-bar" role="img" aria-label={`${today} of ${DAILY_GOAL} points today`}>
            <i style={{ width: `${Math.min(1, today / DAILY_GOAL) * 100}%` }} />
          </span>
        </section>
        <section className="pg-card" aria-label={`The week: ${facts.streak} days in a row`}>
          <span className="pg-h">
            <Flame className="ic is-s" aria-hidden />
            {facts.streak > 0 ? `${facts.streak} ${facts.streak === 1 ? 'day' : 'days'} in a row` : 'No streak yet'}
          </span>
          <div className="pg-week">
            {week.map((d) => (
              <span key={d.key} className={cls(d.points > 0 && 'is-on', d.today && 'is-today')} title={`${d.key}: ${d.points} points`}>
                <i>{d.points > 0 ? <Check className="ic" aria-hidden /> : null}</i>
                {d.letter}
              </span>
            ))}
          </div>
        </section>
      </div>

      <section className="pg-sec" aria-label="Topics by part">
        <span className="pg-h">
          <List className="ic is-s" aria-hidden />
          Topics
          <span>
            {facts.complete} of {total} done
          </span>
          {onTopics && (
            <button type="button" className="lnk" style={{ marginLeft: 'auto' }} onClick={() => (onClose(), onTopics())}>
              All topics
            </button>
          )}
        </span>
        <div className="pg-roads">
          {facts.parts.map((r) => (
            <div key={r.id} className="pg-road">
              <span>{r.name}</span>
              <span className="pg-bar" aria-hidden>
                <i style={{ width: `${r.total ? (r.complete / r.total) * 100 : 0}%` }} />
              </span>
              <span className="pg-num">
                {r.complete} of {r.total}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="pg-boss" aria-label="Boss round">
        <Swords className="ic" aria-hidden />
        <p>
          <b>Boss round.</b> Ten timed questions from across all {total} topics; {BOSS_PASS} right to pass.
          {best ? ` Your best: ${best} of 10.` : ''}
        </p>
        <Button onClick={() => (onClose(), setBoss(true))}>Start the boss round</Button>
      </section>

      <section className="pg-sec" aria-label="Badges">
        <span className="pg-h">
          <Award className="ic is-s" aria-hidden />
          Badges
          <span>
            {won} of {badges.length} won
          </span>
        </span>
        <ul className="pg-badges">
          {badges.map((b) => (
            <li key={b.id} className={cls(b.earned && 'is-won')}>
              <span className="mk" aria-label={b.earned ? 'Won' : 'Not yet'} role="img">
                {b.earned ? <Check className="ic" aria-hidden /> : <Lock className="ic" aria-hidden />}
              </span>
              <span>
                <b>{b.name}</b>
                <small>{b.earned ? b.how : b.need && b.need > 1 ? `${b.how} (${b.have} of ${b.need})` : b.how}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="pg-foot">
        <Button variant="quiet" size="s" pressed={game.sound} onClick={() => setSound(!game.sound)}>
          {game.sound ? <Volume2 className="ic is-s" aria-hidden /> : <VolumeX className="ic is-s" aria-hidden />}
          Sounds are {game.sound ? 'on' : 'off'}
        </Button>
      </div>
    </div>
  )
}
