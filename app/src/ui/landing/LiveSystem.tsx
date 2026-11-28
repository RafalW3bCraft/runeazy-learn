import { useEffect, useMemo, useRef, useState } from 'react'
import { Scene } from '@runeazy/learn-engine/Scene'
import { getLesson, readLesson } from '@runeazy/learn-content/lessons'
import { topicNumber } from '../../lib/course'
import { plain } from '@runeazy/learn-engine/lib/text'
import { useAppStore } from '../../store/useAppStore'
import { TopicKey } from '../frame/KeyLine'
import { MessageShape } from '@runeazy/learn-engine/stage/KeyItem'
import { useIsPhone } from '@runeazy/learn-engine/stage/useIsPhone'
import { Balloon } from '@runeazy/learn-engine/parts/Balloon'
import { useStageRegion } from '../useStageRegion'
import { LIVE, useLiveCaching } from './liveCaching'

/** The message the narration card tells (idea 1, scene 2, message 4 of Caching): the page arriving from the cache. */
function cardMessage() {
  const scene = getLesson(LIVE)?.learn?.[0]?.steps?.[1]
  const packets = scene?.packets ?? []
  const i = packets.length - 1
  const p = packets[i]
  return p ? { n: i + 1, label: p.label ?? '', info: p.info ?? '', kind: p.kind === 'response' ? ('answer' as const) : ('request' as const) } : undefined
}

/** The middle of a part's label, and the top of the part under it, relative to the stage. */
function partAt(stage: DOMRect, el: Element | null) {
  if (!el) return undefined
  const r = el.getBoundingClientRect()
  if (!r.width) return undefined
  return { left: r.left - stage.left, right: r.right - stage.left, top: r.top - stage.top, bottom: r.bottom - stage.top, x: r.left + r.width / 2 - stage.left }
}

const set = (el: HTMLElement | SVGElement | null, vars: Record<string, number>) => {
  if (!el) return
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(`--${k}`, String(Math.round(v)))
}

/**
 * The landing's stage (07): Caching running live (the real Scene and simulation, with numbers on its parts), its
 * flag line and its key; quiet (no view controls). Over it, the drawing's annotations, kept beside the parts they
 * point at as the camera frames the system: a narration card on free floor 17 px from its message, and three
 * short-leader notes. On a phone the parts carry numbered balloons, and their names are listed under the drawing.
 * `quiet`: the system alone, with its flag line but without the card, the notes and the key line (the calm landing).
 */
export function LiveSystem({ quiet, interactive = true, topic = LIVE }: { quiet?: boolean; interactive?: boolean; topic?: string } = {}) {
  const lesson = readLesson(topic)
  useLiveCaching(topic)
  const ready = useAppStore((s) => s.lessonId === topic)
  const rps = useAppStore((s) => (s.lessonId === topic ? s.params.rps : undefined))
  const phone = useIsPhone()
  const stage = useRef<HTMLElement>(null)
  const cam = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const notes = useRef<(HTMLElement | null)[]>([])
  const leaders = useRef<(SVGLineElement | null)[]>([])
  const [shown, setShown] = useState(false)
  useStageRegion(cam)
  const message = cardMessage()
  const parts = useMemo(() => lesson.scene.nodes.filter((n) => !n.walkOnly && n.label), [lesson])

  // Each frame: read where the labels are, and keep the card, the notes, their leaders and the balloons beside them.
  useEffect(() => {
    let frame = 0
    const tick = () => {
      frame = requestAnimationFrame(tick)
      const root = stage.current
      if (!root) return
      const box = root.getBoundingClientRect()
      const label = (id: string) => partAt(box, root.querySelector(`.stage-marks [data-part="${id}"]`))
      const client = label('client')
      const app = label('app')
      const cache = label('cache')
      const db = label('db')
      if (!client || !app || !cache || !db) return
      // The parts stand about 40 px under their labels' feet.
      const foot = (p: typeof client) => ({ x: p.x, y: p.bottom + 40 })
      const a = foot(client)
      const b = foot(app)
      // The message in flight: on the wire from App Server back to Users, a little nearer the App Server.
      const m = { x: a.x + (b.x - a.x) * 0.62, y: a.y + (b.y - a.y) * 0.62 }
      const c = card.current
      if (c) {
        const w = c.offsetWidth
        const h = c.offsetHeight
        // On free floor, below and to the left of its message, its nearest corner 17 px away.
        const left = Math.max(8, m.x - w - 12)
        const top = m.y + 12
        set(c, { x: left, y: top })
        const note = notes.current[1]
        set(note, { x: left, y: top + h + 26 })
      }
      // "live numbers sit on their part": above the cache's label, a leader down to it.
      const n0 = notes.current[0]
      if (n0) set(n0, { x: cache.x - n0.offsetWidth / 2, y: cache.top - 58 })
      line(leaders.current[0], cache.x, cache.top - 32, cache.x, cache.top - 6)
      // "fail a part, see who notices": below and to the left of the database's drum, a short leader up to it.
      // The note is anchored at its bottom right (.note.is-end), to the left of the drum and above the key line; its
      // leader starts at that corner and ends on the drum's left side, about 50 px away.
      const n2 = notes.current[2]
      if (n2) {
        const end = { x: db.left - 150, y: db.bottom + 6 }
        set(n2, end)
        line(leaders.current[1], end.x + 4, end.y - 10, db.left - 100, db.bottom - 12)
      }
      if (!shown) setShown(true)
    }
    const line = (el: SVGLineElement | null, x1: number, y1: number, x2: number, y2: number) => {
      if (!el) return
      el.setAttribute('x1', String(Math.round(x1)))
      el.setAttribute('y1', String(Math.round(y1)))
      el.setAttribute('x2', String(Math.round(x2)))
      el.setAttribute('y2', String(Math.round(y2)))
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [parts, shown])

  return (
    <>
      <main className={`stage lp-live${shown ? ' is-shown' : ''}${phone ? ' is-phone' : ''}`} ref={stage} aria-label={`A live system: ${lesson.meta.title}`}>
        <div className="stage-canvas stage-view">{ready && <Scene interactive={interactive} lessonId={topic} config={lesson.scene} walkthroughs={lesson.walkthroughs} />}</div>
        <div className="stage-cam" ref={cam} aria-hidden />
        <div className="lp-notes" aria-hidden={phone} hidden={quiet}>
          <svg className="leader lp-leaders" aria-hidden>
            <defs>
              <marker id="lp-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path className="head" d="M0 0 L10 5 L0 10z" />
              </marker>
            </defs>
            <line ref={(el) => void (leaders.current[0] = el)} markerEnd="url(#lp-head)" />
            <line ref={(el) => void (leaders.current[1] = el)} markerEnd="url(#lp-head)" />
          </svg>
          {message && (
            <div className="ncard is-free lp-at" ref={card}>
              <div className="nc-h">
                <Balloon state="on">{message.n}</Balloon>
                <MessageShape kind={message.kind} />
                <span className="nc-k">{message.kind === 'answer' ? 'Answer' : 'Request'}</span>
              </div>
              <p className="nc-l">{message.label}</p>
              <p className="nc-s">{message.info}</p>
            </div>
          )}
          <div className="note lp-at" ref={(el) => void (notes.current[0] = el)}>
            live numbers sit on their part
          </div>
          <div className="note lp-at" ref={(el) => void (notes.current[1] = el)}>
            each message says what it carries
          </div>
          <div className="note is-end lp-at" ref={(el) => void (notes.current[2] = el)}>
            fail a part, see who notices
          </div>
          {/* On a phone the stage itself draws one numbered balloon per part (Scene's PartBalloons); none is added here. */}
        </div>
        <div className="stage-flag">
          <span className="live-dot" role="img" aria-label="Running" />
          <span>Live</span>
          <span>
            Topic {topicNumber(topic)}, {lesson.meta.title}
          </span>
          {rps !== undefined && <span>{rps} requests a second</span>}
        </div>
        {!quiet && (
          <div className="keyline">
            <TopicKey />
          </div>
        )}
      </main>
      {phone && (
        <ol className="p-parts lp-parts" aria-label="The parts of the drawing">
          {parts.map((p, i) => (
            <li key={p.id}>
              <Balloon>{i + 1}</Balloon>
              {plain(p.label!)}
            </li>
          ))}
        </ol>
      )}
    </>
  )
}
