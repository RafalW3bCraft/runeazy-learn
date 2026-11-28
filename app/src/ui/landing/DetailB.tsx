import { ArrowRight, Check, Eye, Hand, Lightbulb, MessageCircleQuestion } from 'lucide-react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { useAppStore } from '../../store/useAppStore'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { Chip } from '@runeazy/learn-engine/parts/Chip'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { LoopStop } from '../parts/LoopStop'
import { DetailHead } from './DetailHead'
import { LiveChart } from './LiveChart'
import { EXPERIMENT, LIVE, WATCH, useLandingMove, watchNow } from './liveCaching'
import { bandTask } from './PracticeBand'
import { partOf } from './Picture'
import { Bold, shownNumber } from './words'

const Arrow = () => (
  <span className="arrow" aria-hidden>
    <ArrowRight className="ic is-s" />
  </span>
)

/** A, or B, as the Watch stop shows it: the name, the part it sits on, was and now, and its last 30 s. */
function Watched({ k, node, label }: { k: string; node: string; label: string }) {
  const now = useAppStore((s) => (s.lessonId === LIVE ? watchNow(s, node, label) : undefined))
  const was = useLandingMove((m) => m.was[k])
  const percent = label.endsWith('rate')
  return (
    <div className="w-item">
      <Balloon state="on">{k}</Balloon>
      <span className="name">
        {label}
        <small>on {partOf(node).name}</small>
      </span>
      <span className="delta">
        {was !== undefined && (
          <>
            <s>{shownNumber(was, percent)}</s>
            <ArrowRight className="ic" aria-hidden />
          </>
        )}
        <b>{shownNumber(now, percent)}</b>
      </span>
      <LiveChart node={node} label={label} />
    </div>
  )
}

/**
 * Detail B, Practise (07): the loop of experiment 2, stop by stop: Predict (the lesson's guess, the right one
 * picked), Do (the task and its control), Watch (A and B, live from the system above), Why (the lesson's reason).
 */
export function DetailB() {
  const { lesson, exp, control, to } = bandTask()
  const from = useLandingMove((m) => m.from)
  const guess = lesson.guesses?.[EXPERIMENT]
  const next = lesson.experiments?.[EXPERIMENT + 1]
  const slider = control.type === 'slider' ? control : undefined
  const max = slider?.max ?? to
  const target = lesson.scene.nodes.find((n) => control.target?.includes(n.id))
  return (
    <section className="det" aria-label="Detail B" id="how">
      <DetailHead letter="B" kicker="Practise" title="Say what will happen. Then make it happen." under={<LoopStop here="Watch" className="det-stops" />}>
        <p>Every topic has experiments on the live system. Each one is the same five stops beside the stage, never over it: see the idea, predict, do it, watch the numbers it names, and read why. The quiz is the same loop.</p>
      </DetailHead>
      <div className="det-box phase-cols">
        <div className="pcol">
          <Arrow />
          <div className="pcol-h">
            <Balloon state="done">
              <MessageCircleQuestion className="ic" aria-hidden />
            </Balloon>
            Predict<span className="kick">After See: a guess</span>
          </div>
          <p className="lp-q">{guess?.q ?? 'What do you think will happen?'}</p>
          <ul className="guess">
            {guess?.options.map((o, i) => (
              <li key={o} className={cls(i === guess.answer && 'is-on')}>
                <span className="radio" aria-hidden />
                {o}
              </li>
            ))}
          </ul>
        </div>
        <div className="pcol">
          <Arrow />
          <div className="pcol-h">
            <Balloon state="done">
              <Hand className="ic" aria-hidden />
            </Balloon>
            Do<span className="kick">By hand, or in one click</span>
          </div>
          <p>
            <Bold text={exp.do[0]} />
          </p>
          <div className="ctl is-task">
            <div className="ctl-head">
              <span className="on">
                <LogoTile tech={target?.tech} name={control.label} size={18} />
              </span>
              <b>{control.label}</b>
              <span className="val">
                {to}
                <i>{slider?.unit}</i>
              </span>
            </div>
            <div className="ctl-body">
              <div className="scale" style={{ '--v': `${(to / max) * 100}%`, '--w': `${(from / max) * 100}%`, '--n': slider ? (slider.max - slider.min) / slider.step : 8 } as React.CSSProperties}>
                <span className="rail" />
                <span className="fill" />
                <span className="ticks" />
                <span className="was" />
                <span className="knob" />
                <span className="ends">
                  <span>{slider?.min ?? 0}</span>
                  <span className="mid">was {from}</span>
                  <span>{max}</span>
                </span>
              </div>
            </div>
          </div>
          <p>
            <a
              className="lnk"
              href={`/learn/topic/${LIVE}/try`}
              onClick={(e) => {
                e.preventDefault()
                useAppStore.getState().navigate({ lessonId: LIVE, path: 'try' })
              }}
            >
              Set it up for me, in the topic
            </a>
          </p>
        </div>
        <div className="pcol">
          <Arrow />
          <div className="pcol-h">
            <Balloon state="on">
              <Eye className="ic" aria-hidden />
            </Balloon>
            <b className="hl">Watch</b>
            <span className="kick">Two numbers</span>
          </div>
          {WATCH.map((w) => (
            <Watched key={w.key} k={w.key} node={w.node} label={w.label} />
          ))}
        </div>
        <div className="pcol">
          <div className="pcol-h">
            <Balloon state="todo">
              <Lightbulb className="ic" aria-hidden />
            </Balloon>
            Why<span className="kick">Beside your guess</span>
          </div>
          <p className="why-box">{exp.why}</p>
          <p>
            <Chip kind="answer">
              <Check className="ic is-s" aria-hidden />
              Your guess was right
            </Chip>
          </p>
          {exp.then && (
            <p>
              <Bold text={exp.then} />
            </p>
          )}
          {next && (
            <p className="lp-then">
              Then experiment {EXPERIMENT + 2}:{' '}
              <b>
                <Bold text={next.do[0].replace(/\*\*/g, '')} />
              </b>
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
