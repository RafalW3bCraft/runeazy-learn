import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Swords, Trophy, X } from 'lucide-react'
import { Button } from './parts/Button'
import { IconButton } from './parts/IconButton'
import { COURSE } from '../lib/course'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { BOSS_PASS, BOSS_SECONDS, bossPoints, drawBoss, seeded } from '../lib/game'
import { play } from '../lib/sound'
import { useAppStore } from '../store/useAppStore'

/**
 * A boss round: ten questions drawn from all the course's topics, each against the clock. Seven right beats the
 * boss. Points are given for the best round, so it can be tried as often as wanted.
 */
export function BossRound() {
  const close = useAppStore((s) => s.setBoss)
  const finish = useAppStore((s) => s.finishBoss)
  const best = useAppStore((s) => s.game.boss.course ?? 0)
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1e9))
  const questions = useMemo(() => {
    const topics = COURSE.map((t) => ({ title: t.title, quiz: t.lesson.quiz }))
    return drawBoss(topics, seeded(seed))
  }, [seed])
  const [at, setAt] = useState(-1)
  const [picked, setPicked] = useState<number | null>(null)
  const [right, setRight] = useState(0)
  const [left, setLeft] = useState(BOSS_SECONDS)
  const q = questions[at]
  const over = at >= questions.length
  const answered = picked !== null

  // The clock: one tick a second while a question is open. Running out counts as a wrong answer.
  useEffect(() => {
    if (!q || answered) return
    if (left <= 0) {
      setPicked(-1)
      play('wrong')
      return
    }
    const timer = setTimeout(() => setLeft(left - 1), 1000)
    return () => clearTimeout(timer)
  }, [q, answered, left])

  useEffect(() => {
    if (over) finish(right)
  }, [over, finish, right])

  const answer = (i: number) => {
    if (answered || !q) return
    setPicked(i)
    if (i === q.answer) {
      setRight(right + 1)
      play('right')
    } else play('wrong')
  }
  const next = () => {
    setAt(at + 1)
    setPicked(null)
    setLeft(BOSS_SECONDS)
  }
  const again = () => {
    setSeed(Math.floor(Math.random() * 1e9))
    setAt(0)
    setPicked(null)
    setRight(0)
    setLeft(BOSS_SECONDS)
  }
  const won = right >= BOSS_PASS

  // Esc leaves; 1 to 4 answer; Enter goes on once answered.
  const keys = useRef({ answer, next, answered, close })
  keys.current = { answer, next, answered, close }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = keys.current
      if (e.key === 'Escape') k.close(false)
      else if (/^[1-4]$/.test(e.key) && !k.answered) k.answer(Number(e.key) - 1)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const name = 'Boss round'
  return (
    <div className="br-scrim" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="br" role="dialog" aria-modal="true" aria-label={name}>
        <div className="br-h">
          <Swords className="ic" aria-hidden />
          <b>{name}</b>
          {at >= 0 && !over && (
            <span className="hint">
              Question <span className="pg-num">{at + 1}</span> of {questions.length} · <span className="pg-num">{right}</span> right
            </span>
          )}
          <IconButton label="Leave the boss round (Esc)" onClick={() => close(false)}>
            <X className="ic" aria-hidden />
          </IconButton>
        </div>
        {at < 0 ? (
          <>
            <p className="br-q">
              {questions.length} questions from across all {COURSE.length} topics, {BOSS_SECONDS} seconds each. Get {BOSS_PASS} right to beat the boss.
            </p>
            {best > 0 && (
              <p className="br-from">
                Your best: <b className="pg-num">{best}</b> of {questions.length}
              </p>
            )}
            <div className="br-go">
              <Button size="l" className="is-next" onClick={next} disabled={questions.length === 0} autoFocus>
                <span>
                  <small>Ten questions</small>
                  <span className="t">Start</span>
                </span>
                <ArrowRight className="ic is-l" aria-hidden />
              </Button>
            </div>
          </>
        ) : over ? (
          <>
            <p className="br-score">
              {won && <Trophy className="ic" aria-hidden />}
              {right} of {questions.length}
            </p>
            <p className="br-q">
              {won ? `Boss beaten. That is worth ${bossPoints(right)} points.` : `The boss wins this time: ${BOSS_PASS} right beats it. The topics it asked about are worth another look.`}
            </p>
            <div className="br-go">
              <Button onClick={again}>Play again</Button>
              <Button size="l" className="is-next" onClick={() => close(false)} autoFocus>
                <span>
                  <small>Back to where you were</small>
                  <span className="t">Done</span>
                </span>
                <ArrowRight className="ic is-l" aria-hidden />
              </Button>
            </div>
          </>
        ) : (
          q && (
            <div className="br-body" key={at}>
              <div className={cls('br-time', left <= 5 && 'is-low')} role="timer" aria-label={`${left} seconds left`}>
                <i style={{ width: `${((answered ? left : Math.max(0, left - 1)) / BOSS_SECONDS) * 100}%` }} />
              </div>
              <p className="br-from">From {q.topic}</p>
              <p className="br-q">{q.q}</p>
              <ol className="br-opts">
                {q.options.map((o, i) => (
                  <li key={i}>
                    <button type="button" className={cls('br-opt', answered && i === q.answer && 'is-right', answered && i === picked && i !== q.answer && 'is-wrong')} disabled={answered} onClick={() => answer(i)}>
                      <kbd>{i + 1}</kbd>
                      <span>{o}</span>
                    </button>
                  </li>
                ))}
              </ol>
              {answered && (
                <>
                  <p className="br-why">
                    <b>{picked === q.answer ? 'Right.' : picked === -1 ? 'Out of time.' : 'Not this one.'}</b> {q.explain}
                  </p>
                  <div className="br-go">
                    <Button size="l" className="is-next" onClick={next} autoFocus>
                      <span>
                        <small>Next</small>
                        <span className="t">{at + 1 < questions.length ? `Question ${at + 2} of ${questions.length}` : 'See the result'}</span>
                      </span>
                      <ArrowRight className="ic is-l" aria-hidden />
                    </Button>
                  </div>
                </>
              )}
            </div>
          )
        )}
      </div>
    </div>
  )
}
