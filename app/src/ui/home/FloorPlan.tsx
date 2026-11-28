import { Check, ChevronDown, FlaskConical } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { LEVELS, type Level } from '@runeazy/learn-engine/types'
import { cls } from '@runeazy/learn-engine/lib/cls'
import { courseTopic, COURSE } from '../../lib/course'
import { DOORS, LETTERS, neighbours, notesOf, plan, step, TITLE_AT, type Door, type PlanCell, type PlanNote, type PlanRoom } from '../../lib/floorPlan'
import { coreCells, nextOnRoad, roadState, rowState } from '../../lib/home'
import { LEVEL_NAME } from '../../lib/levels'
import { companies, realSystem } from '../../lib/realWorld'
import { modelOf } from '../../lib/world'
import { CompanyTile } from './CompanyBlock'
import { practise, practiseHref, realHref, realStep, understand, understandHref } from './doors'
import { PartIcon } from './PartIcon'
import { CoreDashes, coreWords } from './TopicRow'
import { useHome } from './useHome'
import { setMap, setPointed, useHomeView, type MapMark } from './useHomeView'

/**
 * The Map (the floor plan): all 48 topics as one building drawn as an architect's plan. Each part of a
 * system is a room with a double wall, each topic a part of the stage in its own grid cell with its full name beside
 * it; rulers give every topic an address (Load Balancer is D1). The request walks from room to room through doors
 * that say what goes through them. Progress is on the drawing (a tick, the three squares, bold on your road), as are
 * where you are (the highlighter) and what is next (an ink outline). Pointing at a topic lifts it and shows its card in
 * the You column; its name opens Understand, the flask Practise. By company keeps the same cells with each company's
 * system; By level road (or the Highlight menu) numbers a road's stops and sets the rest back.
 */

/** Track list of the plan: the ruler, then per band (a corridor before every band but the first) a plaque row and its item rows. */
function tracks(bands: number[]) {
  const rows = ['min-content']
  const head: number[] = []
  const item: Record<number, number> = {}
  let n = 1
  bands.forEach((count, b) => {
    if (b) rows.push('var(--fp-corr)')
    head.push(rows.length + 1)
    // A fixed plaque row: a spanning title block would otherwise pour its height into it (blank under a plaque).
    rows.push('var(--fp-head)')
    for (let i = 0; i < count; i++) {
      item[n++] = rows.length + 1
      rows.push('auto')
    }
  })
  return { rows: rows.join(' '), head, item }
}

interface Marks {
  here?: string
  start?: string
  next?: string
  road: string[]
  /** The highlighted road, in order, and its next stop; undefined: nothing highlighted. */
  lit?: { ids: string[]; next?: string }
  company?: string | null
  pointed: string | null
  related: string[]
}

export function FloorPlan({ real }: { real: boolean }) {
  const home = useHome()
  const view = useHomeView()
  const p = plan()
  const t = useMemo(() => tracks(p.bands), [p])
  const mark: MapMark = view.mark ?? (view.road ? 'mine' : 'none')
  const litLevel: Level | undefined = real ? undefined : mark === 'mine' ? home.level : mark === 'none' ? undefined : mark
  const lit = useMemo(() => {
    if (!litLevel) return undefined
    const road = roadState(litLevel, home.progress)
    return { ids: road.ids, next: nextOnRoad(road, litLevel === home.level ? home.cont?.id : undefined), level: litLevel }
  }, [litLevel, home.progress, home.level, home.cont?.id])
  const rel = view.pointed ? neighbours(view.pointed) : {}
  const marks: Marks = {
    here: home.cont?.id,
    start: home.start?.id,
    next: home.next?.id,
    road: home.road.ids,
    lit,
    company: real ? view.company : undefined,
    pointed: view.pointed,
    related: [rel.before, rel.after].filter((x): x is string => !!x),
  }
  const notes = notesOf(p, { here: marks.here, start: marks.start, next: marks.next })
  const pointedCell = p.cells.find((c) => c.id === view.pointed)
  const ref = useRef<HTMLDivElement>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-cell]')?.dataset.cell
    if (!at) return
    if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault()
      practise(at)
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const to = e.key === 'Home' ? COURSE[0].id : e.key === 'End' ? COURSE[COURSE.length - 1].id : step(p.cells, at, e.key as 'ArrowUp')
    setPointed(to)
    ref.current?.querySelector<HTMLElement>(`[data-cell="${to}"] .fp-nm`)?.focus()
  }

  return (
    <div className={cls('fp-pane', lit && 'is-lit', real && 'is-real', real && view.company && 'is-co')}>
      <div className="fp" ref={ref} style={{ gridTemplateRows: t.rows }} onKeyDown={onKeyDown} role="group" aria-label={`All ${COURSE.length} topics as one building, in the order a request meets them`}>
        {[...LETTERS].map((l, c) => (
          <span key={l} className={cls('fp-rl is-col', pointedCell?.col === c && 'is-hot')} style={{ gridArea: `1 / ${c + 2}` }} aria-hidden>
            {l}
          </span>
        ))}
        {Object.entries(t.item).map(([row, line]) => (
          <span key={row} className={cls('fp-rl is-row', pointedCell?.row === Number(row) && 'is-hot')} data-row={row} style={{ gridArea: `${line} / 1` }} aria-hidden>
            {row}
          </span>
        ))}
        {p.rooms.map((room) => (
          <Room key={room.id} room={room} head={t.head[room.band]} end={t.item[room.row + room.rows - 1] + 1} marks={marks} real={real} notes={notes.filter((n) => n.room === room.id)} home={home} />
        ))}
        <TitleBlock style={{ gridColumn: `${TITLE_AT.col + 2} / span ${TITLE_AT.span}`, gridRow: `${t.head[TITLE_AT.band]} / ${t.item[p.bandRow[TITLE_AT.band] + p.bands[TITLE_AT.band] - 1] + 1}` }} real={real} mark={mark} level={home.level} lit={lit?.level} company={view.company} />
        <Walk mark={marks.here ?? marks.start} real={real} />
      </div>
    </div>
  )
}

/** A room: its plaque (opening that part of the list), its count, its parts and the notes on its floor. */
function Room({ room, head, end, marks, real, notes, home }: { room: PlanRoom; head: number; end: number; marks: Marks; real: boolean; notes: PlanNote[]; home: ReturnType<typeof useHome> }) {
  const done = room.cells.filter((c) => {
    const t = courseTopic(c.id)
    return t && rowState(t.lesson, home.progress[c.id]) === 'done'
  }).length
  const at = (col: number, row: number): CSSProperties => ({ gridArea: `${row - room.row + 2} / ${col - room.col + 1}` })
  return (
    <section className="fp-room" data-room={room.id} aria-label={`${room.name}: ${room.about}`} style={{ gridColumn: `${room.col + 2} / span ${room.span}`, gridRow: `${head} / ${end}` }}>
      <button type="button" className="fp-plaque" title={`${room.about}. Open this part of the list`} onClick={() => openInList(room.name)}>
        {room.name}
      </button>
      <span className="fp-count" title={`${done} of ${room.cells.length} done`}>
        <b>{done}</b>/{room.cells.length}
      </span>
      {room.cells.map((c) => (
        <Part key={c.id} cell={c} marks={marks} real={real} style={at(c.col, c.row)} home={home} top={c.row === room.row} />
      ))}
      {notes.map((n) => (
        <Note key={n.kind} note={n} room={room} home={home} style={at(n.col, n.row)} />
      ))}
    </section>
  )
}

/** Opens the List at a part of a system, its first row focused. */
function openInList(name: string) {
  setMap(false)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const block = [...document.querySelectorAll<HTMLElement>('.contents section.c-d')].find((s) => s.getAttribute('aria-label') === name)
      block?.scrollIntoView({ block: 'nearest' })
      block?.querySelector<HTMLElement>('.c-nm')?.focus()
    }),
  )
}

/** A colon title keeps its main name on top and the rest on a smaller second line: "Safe deploys" over "blue-green, canary, rollback". */
const split = (title: string): [string, string?] => {
  const i = title.indexOf(':')
  return i > 0 ? [title.slice(0, i), title.slice(i + 1).trim()] : [title]
}

/** One part: the stage's part and the name (Understand), its state, and the flask (Practise). */
function Part({ cell, marks, real, style, home, top }: { cell: PlanCell; marks: Marks; real: boolean; style: CSSProperties; home: ReturnType<typeof useHome>; top: boolean }) {
  const t = courseTopic(cell.id)
  if (!t) return null
  const p = home.progress[cell.id]
  const state = rowState(t.lesson, p)
  const cells = coreCells(t.lesson, p)
  const sys = real ? realSystem(cell.id) : undefined
  const [main, sub] = sys ? [`${sys.company}: ${sys.short}`] : split(t.title)
  const here = marks.here === cell.id
  const start = marks.start === cell.id
  const stop = marks.lit ? marks.lit.ids.indexOf(cell.id) : -1
  const off = (marks.lit && stop < 0) || (marks.company && sys?.company !== marks.company)
  const label = sys ? `Real system: ${sys.company}, ${sys.system} (topic ${t.number}, ${t.title}), ${cell.ref}` : `${t.number}. ${t.title}, ${cell.ref}: understand it`
  return (
    <div
      className={cls(
        'fp-eq',
        marks.road.includes(cell.id) && 'on-road',
        state === 'done' && 'is-done',
        (here || start) && 'is-here',
        marks.next === cell.id && !here && !start && 'is-next',
        marks.pointed === cell.id && 'is-pt',
        marks.related.includes(cell.id) && 'is-rel',
        stop >= 0 && 'is-stop',
        off && 'is-off',
        top && 'is-top',
      )}
      data-cell={cell.id}
      data-ref={cell.ref}
      style={style}
      onPointerEnter={() => setPointed(cell.id)}
      onFocus={() => setPointed(cell.id)}
    >
      {/* The part's picture is the live system it is practised on: it opens Practise, and shows its flask while it is
          pointed at, focused, where you are or next. It never leaves the part, and takes no room from the name. */}
      <a className="fp-fl" href={practiseHref(cell.id)} tabIndex={marks.pointed === cell.id ? 0 : -1} aria-label={`Practise ${t.title}`} title={`Practise ${t.title} (Shift+Enter)`} onClick={(e) => practise(cell.id, e)}>
        <span className="fp-ico">
          {sys ? <CompanyTile name={sys.company} mono /> : <PartIcon type={modelOf(cell.id)} />}
          {state === 'done' && (
            <span className="fp-ok" role="img" aria-label="Done">
              <Check className="ic" aria-hidden />
            </span>
          )}
          <span className="fp-flb" aria-hidden>
            <FlaskConical className="ic" />
          </span>
        </span>
      </a>
      <a
        className="fp-nm"
        href={sys ? realHref(cell.id) : understandHref(cell.id)}
        aria-label={label}
        aria-current={here ? 'location' : undefined}
        onClick={(e) => (sys ? realStep(cell.id, e) : understand(cell.id, e))}
      >
        <span className="fp-name">
          {main}
          {sub && <small>{sub}</small>}
          {state === 'started' && !sys && (
            <span className="fp-st">
              <CoreDashes cells={cells} title={coreWords(cells)} />
            </span>
          )}
        </span>
      </a>
      {stop >= 0 && <span className={cls('fp-rn', marks.lit?.next === cell.id && 'is-next')}>{stop + 1}</span>}
    </div>
  )
}

/** A note written on the floor of a room, in an empty bay. */
function Note({ note, room, home, style }: { note: PlanNote; room: PlanRoom; home: ReturnType<typeof useHome>; style: CSSProperties }) {
  let body: ReactNode
  if (note.kind === 'here' && home.cont)
    body = (
      <>
        <span className="fp-pin" aria-hidden />
        <span>
          <b>You are here</b>
          <br />
          {home.cont.position.at(-1)}
        </span>
      </>
    )
  else if (note.kind === 'start' && home.start)
    body = (
      <>
        <span className="fp-pin" aria-hidden />
        <span>
          <b>Start here</b>
          <br />
          1 of {home.road.total} on your road
        </span>
      </>
    )
  else if (note.kind === 'next' && home.next) {
    const at = home.road.ids.indexOf(home.next.id) + 1
    body = (
      <>
        <span className="fp-chip">Next on your road</span>
        <span>
          Stop {at} of {home.road.total}
        </span>
      </>
    )
  } else if (note.kind === 'entry') body = <span>A request starts in the browser</span>
  else if (note.kind === 'about') body = <span>{room.about}</span>
  if (!body) return null
  return (
    <p className={cls('fp-note', `is-${note.kind}`)} style={style}>
      {body}
    </p>
  )
}

/** The title block of the sheet: its name, who it is drawn for, the key, and what is highlighted (or which company). */
function TitleBlock({ style, real, mark, level, lit, company }: { style: CSSProperties; real: boolean; mark: MapMark; level: Level; lit?: Level; company: string | null }) {
  const all = useMemo(() => companies().map((c) => c.name), [])
  return (
    <div className="fp-tb" style={style}>
      <div className="fp-tb-ttl">
        <span className="fp-tb-k">
          <span className="fp-tb-sh">Sheet 1 of 1</span>
          {LEVEL_NAME[level]} road
        </span>
        {real ? `${COURSE.length} real systems, one building` : `All ${COURSE.length} topics, one building`}
      </div>
      <label className="fp-tb-pick">
        <span className="fp-tb-k">{real ? 'Company' : 'Highlight'}</span>
        <span className="fp-tb-sel">
          {real ? (
            <select value={company ?? ''} onChange={(e) => useHomeView.setState({ company: e.target.value || null })}>
              <option value="">Every company</option>
              {all.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : (
            <select value={mark} onChange={(e) => useHomeView.setState({ mark: e.target.value as MapMark })}>
              <option value="none">Nothing</option>
              <option value="mine">Your road ({LEVEL_NAME[level]})</option>
              {LEVELS.filter((l) => l !== level).map((l) => (
                <option key={l} value={l}>
                  {LEVEL_NAME[l]} road
                </option>
              ))}
            </select>
          )}
          <ChevronDown className="ic is-s" aria-hidden />
        </span>
      </label>
      <div className="fp-tb-key">
        <span>
          <span className="fp-ok is-key" aria-hidden>
            <Check className="ic" />
          </span>
          done
        </span>
        <span>
          <span className="cp" aria-hidden>
            <i className="f" />
            <i className="h" />
            <i />
          </span>
          started
        </span>
        <span>
          <span className="fp-sw is-here" aria-hidden />
          you are here
        </span>
        <span>
          <span className="fp-sw is-next" aria-hidden />
          next
        </span>
        {lit ? (
          <span>
            <span className="fp-rn is-key" aria-hidden>
              1
            </span>
            stop on the road
          </span>
        ) : (
          <span>
            <b>Bold</b> on your road
          </span>
        )}
        <span>
          <svg className="fp-key-go" width="26" height="10" aria-hidden>
            <line x1="1" y1="5" x2="19" y2="5" />
            <path d="M18 1l7 4-7 4z" />
          </svg>
          request
        </span>
      </div>
    </div>
  )
}

/** One drawn door: the gaps in the walls, the way through, its label, and a message moving along it. */
interface DrawnDoor {
  door: Door
  gaps: { x: number; y: number; w: number; h: number }[]
  jambs: [number, number, number, number][]
  /** The way through, as points: two for a straight door, three for one that turns into a side wall. */
  go: [number, number][]
  label?: { x: number; y: number; turn: number; anchor: 'start' | 'middle' }
}

/** The middle of a way, for the still message when motion is reduced. */
const midOf = (go: [number, number][]): [number, number] => (go.length > 2 ? go[1] : [(go[0][0] + go[1][0]) / 2, (go[0][1] + go[1][1]) / 2])

const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The way a request walks through the building, drawn over the rooms: each door is a gap in two walls with jambs, an
 * arrow through it and what goes through ("route", "miss", "later"). Measured from the rooms on the page, again
 * whenever the plan changes size.
 */
function Walk({ mark, real }: { mark?: string; real: boolean }) {
  const [drawn, setDrawn] = useState<{ doors: DrawnDoor[]; entry?: [number, number]; leader?: [number, number][] }>({ doors: [] })
  const svg = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => {
    const el = svg.current?.parentElement
    if (!el) return
    const measure = () => {
      const base = el.getBoundingClientRect()
      const box = (id: string) => {
        const r = el.querySelector(`[data-room="${id}"]`)?.getBoundingClientRect()
        return r && { l: r.left - base.left, r: r.right - base.left, t: r.top - base.top, b: r.bottom - base.top }
      }
      const rooms = () => [...el.querySelectorAll<HTMLElement>('.fp-room')].map((q) => box(q.dataset.room!)!).filter(Boolean)
      const row = (n: number) => {
        const r = el.querySelector(`.fp-rl[data-row="${n}"]`)?.getBoundingClientRect()
        return r && { t: r.top - base.top, h: r.height }
      }
      // A room's count never goes away: where the room is too narrow for it beside the plaque ("Names and the edge"),
      // it moves to the room's bottom wall, in the stretch left clear by the plaque and count of the room below.
      for (const room of el.querySelectorAll<HTMLElement>('.fp-room')) {
        const plaque = room.querySelector('.fp-plaque')
        const count = room.querySelector<HTMLElement>('.fp-count')
        if (!plaque || !count) continue
        count.classList.remove('is-low')
        count.style.left = ''
        if (count.getBoundingClientRect().left >= plaque.getBoundingClientRect().right + 4) continue
        count.classList.add('is-low')
        const me = room.getBoundingClientRect()
        const below = [...el.querySelectorAll('.fp-room')].map((q) => q.getBoundingClientRect()).find((q) => q.top >= me.bottom - 1 && q.left < me.right && me.left < q.right)
        const taken = below ? [...el.querySelectorAll('.fp-plaque, .fp-count:not(.is-low)')].map((q) => q.getBoundingClientRect()).filter((q) => q.top < below.top + 4 && q.bottom > below.top - 4) : []
        const w = count.getBoundingClientRect().width
        // The clear stretches of this bottom wall, inside its corners; the count goes in the middle of the widest.
        let spans: [number, number][] = [[me.left + 7, me.right - 7]]
        for (const q of taken) spans = spans.flatMap(([a, b]) => (q.right + 3 <= a || q.left - 3 >= b ? [[a, b] as [number, number]] : ([[a, q.left - 3], [q.right + 3, b]] as [number, number][]).filter(([x, y]) => y > x)))
        const best = spans.reduce<[number, number] | undefined>((m, sp) => (!m || sp[1] - sp[0] > m[1] - m[0] ? sp : m), undefined)
        if (best && best[1] - best[0] >= w) count.style.left = `${(best[0] + best[1]) / 2 - w / 2 - me.left}px`
      }
      const plaques = [...el.querySelectorAll('.fp-plaque, .fp-count')].map((x) => {
        const r = x.getBoundingClientRect()
        return { el: x, l: r.left - base.left - 4, r: r.right - base.left + 4, t: r.top - base.top, b: r.bottom - base.top }
      })
      const p = plan()
      const W = 20
      const doors: DrawnDoor[] = []
      for (const door of DOORS) {
        const A = box(door.from)
        const B = box(door.to)
        const ra = p.rooms.find((r) => r.id === door.from)!
        if (!A || !B) continue
        if (door.under) {
          // Under the band: out of the first room's bottom wall near its corner, along the corridor (clear of the plaques
          // that stand on the walls below it), into the second room's bottom wall near its corner. No room is crossed.
          const below = rooms().filter((q) => q.t >= Math.max(A.b, B.b) - 1).reduce((m, q) => Math.min(m, q.t), Infinity)
          const bot = Math.max(A.b, B.b)
          const corr = Number.isFinite(below) ? below - bot : 20
          const y = bot + Math.min(corr / 2, Math.max(4, corr / 2 - 5))
          const fwd = A.r <= B.l
          const x0 = fwd ? A.r - 64 : A.l + 64
          const x1 = fwd ? B.l + 24 : B.r - 24
          const gaps = [x0, x1].map((x, i) => ({ x: x - W / 2, y: (i ? B.b : A.b) - 5, w: W, h: 10 }))
          const jambs = [x0, x1].flatMap((x, i) => {
            const b = i ? B.b : A.b
            return [[x - W / 2, b - 4, x - W / 2, b + 4], [x + W / 2, b - 4, x + W / 2, b + 4]] as [number, number, number, number][]
          })
          const go: [number, number][] = [[x0, A.b - 8], [x0, y], [x1, y], [x1, B.b - 8]]
          // Its label on the corridor, in the longest stretch clear of the plaques, counts and the other doors.
          const w = door.label.length * 8 + 8
          const busy = [
            ...plaques.filter((q) => q.t < y + 8 && q.b > y - 8).map((q) => [q.l, q.r]),
            ...doors.flatMap((d) => d.gaps.filter((g) => g.y < y + 8 && g.y + g.h > y - 8).map((g) => [g.x - 2, g.x + g.w + 2])),
            // Well clear of another door's word, so two words never read as one ("miss later").
            ...doors.flatMap((d) => (d.label && !d.label.turn && Math.abs(d.label.y - y) < 14 ? [[d.label.x - 16, d.label.x + d.door.label.length * 8 + 16]] : [])),
            [x0 - 8, x0 + 8],
            [x1 - 8, x1 + 8],
          ] as [number, number][]
          let spans: [number, number][] = [[Math.min(x0, x1), Math.max(x0, x1)]]
          for (const [a, b] of busy) spans = spans.flatMap(([p0, p1]) => (b <= p0 || a >= p1 ? [[p0, p1] as [number, number]] : ([[p0, a], [b, p1]] as [number, number][]).filter(([u, v]) => v > u)))
          const best = spans.reduce<[number, number] | undefined>((m, sp) => (!m || sp[1] - sp[0] > m[1] - m[0] ? sp : m), undefined)
          const label = best && best[1] - best[0] >= w - 8 ? { x: (best[0] + best[1]) / 2, y, turn: 0, anchor: 'middle' as const } : undefined
          doors.push({ door, gaps, jambs, go, label })
          continue
        }
        if (A.r <= B.l || B.r <= A.l) {
          // Side by side: a door in the side walls, at a row of the band.
          const at = p.bandRow[ra.band] + Math.floor(door.at)
          const rr = row(at)
          if (!rr) continue
          const y = rr.t + (door.at - Math.floor(door.at)) * rr.h
          const fwd = A.r <= B.l
          const [L, R] = fwd ? [A, B] : [B, A]
          const via = door.through ? box(door.through) : undefined
          const walls: [number, number][] = via ? [[L.r, via.l], [via.r, R.l]] : [[L.r, R.l]]
          const gaps = walls.map(([x1, x2]) => ({ x: x1 - 5, y: y - W / 2, w: x2 - x1 + 10, h: W }))
          const jambs = walls.flatMap(([x1, x2]) => [[x1 - 4, y - W / 2, x2 + 4, y - W / 2], [x1 - 4, y + W / 2, x2 + 4, y + W / 2]] as [number, number, number, number][])
          const go: [number, number][] = fwd ? [[L.r - 8, y], [R.l + 8, y]] : [[R.l + 8, y], [L.r - 8, y]]
          const label = via ? { x: (via.l + via.r) / 2, y: y - 8, turn: 0, anchor: 'middle' as const } : { x: (L.r + R.l) / 2, y: y + W / 2 + 6, turn: 90, anchor: 'start' as const }
          doors.push({ door, gaps, jambs, go, label })
        } else {
          // One above the other: a door in the floor, across the corridor between the bands.
          const [T, U] = A.b <= B.t ? [A, B] : [B, A]
          const l = Math.max(T.l, U.l)
          const r = Math.min(T.r, U.r)
          // The plaques and counts standing on the lower room's wall: the door and its label keep clear of them.
          const wall = plaques.filter((q) => q.t < U.t + 2 && q.b > T.b - 2)
          const hits = (a: number, b: number) => wall.find((q) => q.l < b && a < q.r)
          let x = l + (r - l) * door.at
          for (let i = 0; i < 3; i++) {
            const q = hits(x - W / 2, x + W / 2)
            if (!q) break
            x = q.r + W / 2 + 4 <= r - W / 2 ? q.r + W / 2 + 4 : q.l - W / 2 - 4
          }
          // No clear place in a narrow room: the count never gives way, so the door moves. Where the upper room reaches
          // past the lower one's left wall, the way goes down the gap beside it and in through that side wall.
          const stuck = hits(x - W / 2, x + W / 2)
          const fromAbove = A.b <= B.t
          if (stuck && T.l < U.l - W) {
            const beside = rooms().filter((q) => q.r <= U.l + 1 && q.t < U.b && U.t < q.b).reduce((m, q) => Math.max(m, q.r), -Infinity)
            const x0 = Number.isFinite(beside) ? (beside + U.l) / 2 : U.l - 8
            const rr = row(p.bandRow[p.rooms.find((q) => q.id === (fromAbove ? door.to : door.from))!.band] + 1)
            if (rr) {
              const y = rr.t
              const pts: [number, number][] = [[x0, T.b - 8], [x0, y], [U.l + 8, y]]
              doors.push({
                door,
                gaps: [{ x: x0 - W / 2, y: T.b - 5, w: W, h: 10 }, { x: U.l - 5, y: y - W / 2, w: 10, h: W }],
                jambs: [[x0 - W / 2, T.b - 4, x0 - W / 2, T.b + 4], [x0 + W / 2, T.b - 4, x0 + W / 2, T.b + 4], [U.l - 4, y - W / 2, U.l + 4, y - W / 2], [U.l - 4, y + W / 2, U.l + 4, y + W / 2]],
                go: fromAbove ? pts : [...pts].reverse(),
                label: { x: x0, y: y + W / 2 + 6, turn: 90, anchor: 'start' },
              })
              continue
            }
          }
          if (stuck) {
            const name = wall.find((q) => q.el.classList.contains('fp-plaque') && q.l < r && l < q.r)
            const count = wall.find((q) => q.el.classList.contains('fp-count') && name && q.l > name.r - 8 && q.l < r)
            // Between the name and the count, if the door fits there without their margins; else the count moves to the bottom wall.
            if (name && count && count.l + 4 - (name.r - 4) >= W + 6) x = (name.r - 4 + count.l + 4) / 2
            else {
              if (name) x = Math.min(r - W / 2, name.r + W / 2 + 4)
              for (const q of wall) if (q.el.classList.contains('fp-count') && q.l < x + W / 2 && x - W / 2 < q.r) q.el.classList.add('is-low')
            }
          }
          const gaps = [{ x: x - W / 2, y: T.b - 5, w: W, h: U.t - T.b + 10 }]
          const jambs: [number, number, number, number][] = [
            [x - W / 2, T.b - 4, x - W / 2, U.t + 4],
            [x + W / 2, T.b - 4, x + W / 2, U.t + 4],
          ]
          const go: [number, number][] = fromAbove ? [[x, T.b - 8], [x, U.t + 8]] : [[x, U.t + 8], [x, T.b - 8]]
          // Its label beside the gap, on a side clear of the plaques.
          const width = door.label.length * 8
          const right = { l: x + W / 2 + 4, r: x + W / 2 + 4 + width }
          const left = { l: x - W / 2 - 4 - width, r: x - W / 2 - 4 }
          const side = !hits(right.l, right.r) ? right : !hits(left.l, left.r) ? left : undefined
          const label = side && { x: side.l, y: (T.b + U.t) / 2, turn: 0, anchor: 'start' as const }
          doors.push({ door, gaps, jambs, go, label })
        }
      }
      const web = box(p.rooms[0].id)
      const r2 = row(p.bandRow[0] + 2)
      // The leader from the "You are here" (or "Start here") pin to its topic, crossing no other part's picture or name:
      // straight to the nearest point of the topic's cell if that is clear, else along the gutter beside the topic.
      let leader: [number, number][] | undefined
      const pin = el.querySelector('.fp-note.is-here .fp-pin, .fp-note.is-start .fp-pin')?.getBoundingClientRect()
      const toEl = mark ? el.querySelector(`[data-cell="${mark}"]`) : null
      const tr = toEl?.getBoundingClientRect()
      if (pin && tr) {
        const to = { l: tr.left - base.left, r: tr.right - base.left, t: tr.top - base.top, b: tr.bottom - base.top }
        const px = (pin.left + pin.right) / 2 - base.left
        const py = (pin.top + pin.bottom) / 2 - base.top
        const blocks = [...el.querySelectorAll('.fp-eq')]
          .filter((q) => q !== toEl)
          .flatMap((q) => [...q.querySelectorAll('.fp-ico, .fp-name')])
          .map((q) => {
            const r = q.getBoundingClientRect()
            return { l: r.left - base.left - 1, r: r.right - base.left + 1, t: r.top - base.top - 1, b: r.bottom - base.top + 1 }
          })
        const clear = (pts: [number, number][]) =>
          pts.slice(1).every(([x2, y2], i) => {
            const [x1, y1] = pts[i]
            const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2)
            for (let k = 0; k <= n; k++) {
              const x = x1 + ((x2 - x1) * k) / n
              const y = y1 + ((y2 - y1) * k) / n
              if (blocks.some((q) => x > q.l && x < q.r && y > q.t && y < q.b)) return false
            }
            return true
          })
        // Starts clear of the pin's ring (9 px from its middle, towards the first turn).
        const from = (x: number, y: number): [number, number] => {
          const d = Math.hypot(x - px, y - py) || 1
          return [px + ((x - px) * 9) / d, py + ((y - py) * 9) / d]
        }
        const tx = Math.min(Math.max(px, to.l - 3), to.r + 3)
        const ty = Math.min(Math.max(py, to.t - 3), to.b + 3)
        const ways: [number, number][][] = []
        if (Math.hypot(tx - px, ty - py) > 14) {
          ways.push([from(tx, ty), [tx, ty]])
          // Along the gutter beside the topic: to the gutter at the pin's height, then up or down to the cell's corner.
          const ey = py > to.b ? to.b : py < to.t ? to.t : undefined
          // The gutters either side of the topic: halfway to the next part in its row (or 3 px out at a wall).
          const row = [...el.querySelectorAll('.fp-eq')].map((q) => q.getBoundingClientRect()).filter((q) => q.top - base.top < to.b && to.t < q.bottom - base.top)
          const right = row.map((q) => q.left - base.left).filter((x) => x >= to.r - 1).reduce((m, x) => Math.min(m, x), to.r + 6)
          const left = row.map((q) => q.right - base.left).filter((x) => x <= to.l + 1).reduce((m, x) => Math.max(m, x), to.l - 6)
          if (ey !== undefined)
            for (const gx of [(to.r + right) / 2, (to.l + left) / 2]) {
              const bend: [number, number] = [gx, py]
              // A pin right beside the gutter: straight along it, from the edge of the pin's ring.
              const dx = Math.abs(gx - px)
              ways.push(dx > 9 ? [from(gx, py), bend, [gx, ey]] : [[gx, py + Math.sign(ey - py) * Math.sqrt(81 - dx * dx)], [gx, ey]])
            }
        }
        leader = ways.find(clear) ?? ways[0]
      }
      setDrawn({ doors, entry: web && r2 ? [web.l, r2.t] : undefined, leader })
    }
    measure()
    // Again whenever a room or a row changes size (a company's names wrap differently), not only the whole plan.
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    for (const q of el.querySelectorAll('.fp-room, .fp-rl.is-row, .fp-note')) ro.observe(q)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [mark, real])
  return (
    <svg className="fp-walk" ref={svg} aria-hidden>
      <defs>
        <marker id="fp-ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path className="fp-ah" d="M0 0 10 5 0 10z" />
        </marker>
      </defs>
      {drawn.doors.map(({ door, gaps, jambs, go, label }) => (
        <g key={`${door.from}-${door.to}`} className={cls('fp-door', `is-${door.kind}`)}>
          {gaps.map((g, i) => (
            <rect key={i} className="fp-gap" x={g.x} y={g.y} width={g.w} height={g.h} />
          ))}
          {jambs.map(([x1, y1, x2, y2], i) => (
            <line key={i} className="fp-jamb" x1={x1} y1={y1} x2={x2} y2={y2} />
          ))}
          <polyline className="fp-go" points={go.map((q) => q.join(',')).join(' ')} markerEnd="url(#fp-ah)" />
          {door.kind !== 'signal' && (
            <circle className="fp-tok" r="3.6" cx={still ? midOf(go)[0] : 0} cy={still ? midOf(go)[1] : 0}>
              {!still && <animateMotion dur={door.kind === 'request' ? '2.6s' : '4.2s'} repeatCount="indefinite" path={`M${go.map((q) => q.join(',')).join(' L')}`} />}
            </circle>
          )}
          {label && (
            <text className="fp-lbl" x={label.x} y={label.y} textAnchor={label.anchor} dominantBaseline="central" transform={label.turn ? `rotate(${label.turn} ${label.x} ${label.y})` : undefined}>
              {door.label}
            </text>
          )}
        </g>
      ))}
      {drawn.leader && (
        <g className="fp-leader">
          <polyline points={drawn.leader.map((q) => q.join(',')).join(' ')} />
          <circle cx={drawn.leader.at(-1)![0]} cy={drawn.leader.at(-1)![1]} r="2.5" />
        </g>
      )}
      {drawn.entry && (
        <g className="fp-door is-request">
          <rect className="fp-gap" x={drawn.entry[0] - 5} y={drawn.entry[1] - 10} width={10} height={20} />
          <line className="fp-go" x1={drawn.entry[0] - 18} y1={drawn.entry[1]} x2={drawn.entry[0] + 10} y2={drawn.entry[1]} markerEnd="url(#fp-ah)" />
        </g>
      )}
    </svg>
  )
}
