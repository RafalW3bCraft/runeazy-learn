import { ArrowRight } from 'lucide-react'
import { getLesson } from '@runeazy/learn-content/lessons'
import { useAppStore } from '../../store/useAppStore'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { Chip } from '@runeazy/learn-engine/parts/Chip'
import { LogoTile } from '@runeazy/learn-engine/parts/LogoTile'
import { LoopStop } from '../parts/LoopStop'
import { EXPERIMENT, LIVE, WATCH, useLandingMove, watchNow } from './liveCaching'
import { Bold, shownNumber } from './words'

/** The experiment the band shows, from the lesson: its task, the control it names, and where the control goes. */
export function bandTask() {
  const lesson = getLesson(LIVE)!
  const exp = lesson.experiments![EXPERIMENT]
  const set = lesson.tries?.[EXPERIMENT]?.find((s) => 'set' in s && s.set)
  const [key, to] = Object.entries((set && 'set' in set ? set.set : {}) ?? {}).find(([k]) => k !== 'cacheOn') ?? ['cacheSize', 40]
  const control = lesson.scene.sim!.controls!.find((c) => c.key === key)!
  const count = lesson.experiments!.length
  return { lesson, exp, control, to: Number(to), count }
}

/** One watched number, A or B: its name, what it read before the move, and what it reads now. */
function WatchRow({ k, node, label }: { k: string; node: string; label: string }) {
  const now = useAppStore((s) => (s.lessonId === LIVE ? watchNow(s, node, label) : undefined))
  const was = useLandingMove((m) => m.was[k])
  const moved = useLandingMove((m) => m.at !== null)
  const percent = label.endsWith('rate')
  return (
    <div className="w-item">
      <Balloon state="on">{k}</Balloon>
      <span className="name">{label}</span>
      <span className="delta">
        {was !== undefined && (
          <>
            <s>{shownNumber(was, percent)}</s>
            <ArrowRight className="ic" aria-hidden />
          </>
        )}
        {/* Before the move the card shows the live value, marked "now"; after it, was and now (07). */}
        {!moved && <s className="is-now">now</s>}
        <b>{shownNumber(now, percent)}</b>
      </span>
    </div>
  )
}

/**
 * The practice band of the landing (07): experiment 2 as the strip of a topic shows it, drawn into the sheet. Its
 * task with the control on the highlighter, the loop at Watch, the task's control card at its new value, and A and
 * B with what they read before the move and what they read now on the live system above.
 */
export function PracticeBand() {
  const { lesson, exp, control, to, count } = bandTask()
  const from = useLandingMove((m) => m.from)
  // The band says what the live system above is doing: Do until the move is made, then Watch with was and now.
  const moved = useLandingMove((m) => m.at !== null)
  const value = moved ? to : from
  const slider = control.type === 'slider' ? control : undefined
  const max = slider?.max ?? to
  const ticks = slider ? Math.round((slider.max - slider.min) / slider.step) : 8
  const target = lesson.scene.nodes.find((n) => control.target?.includes(n.id))
  return (
    <section className="h-strip" aria-label="A task on the live system">
      <div className="h-task">
        <span className="kick lp-ink">
          Practise · experiment {EXPERIMENT + 1} of {count}
        </span>
        <p className="t">
          <Bold text={exp.do[0]} hl />
        </p>
        <div className="ph-mini">
          <LoopStop here={moved ? 'Watch' : 'Do'} />
        </div>
      </div>
      <div className="ctl is-task" aria-label={`${control.label}: ${value} ${slider?.unit ?? ''}${moved ? `, was ${from}` : ''}`}>
        <div className="ctl-head">
          <span className="on">
            <LogoTile tech={target?.tech} name={target?.label ?? control.label} size={18} />
          </span>
          <b>{control.label}</b>
          <Chip kind="task">Task</Chip>
          <span className="val">
            {value}
            <i>{slider?.unit}</i>
          </span>
        </div>
        <div className="ctl-body">
          <div className="scale" style={{ '--v': `${(value / max) * 100}%`, '--w': `${(from / max) * 100}%`, '--n': ticks } as React.CSSProperties}>
            <span className="rail" />
            <span className="fill" />
            <span className="ticks" />
            <span className="was" />
            <span className="knob" />
            <span className="ends">
              <span>{slider?.min ?? 0}</span>
              <span className="mid">{moved ? `was ${from}` : `to ${to}`}</span>
              <span>{max}</span>
            </span>
          </div>
        </div>
      </div>
      <div className="lp-watch">
        {WATCH.map((w) => (
          <WatchRow key={w.key} k={w.key} node={w.node} label={w.label} />
        ))}
      </div>
    </section>
  )
}
