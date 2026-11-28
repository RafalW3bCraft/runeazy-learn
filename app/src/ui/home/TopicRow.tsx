import { Check, FlaskConical } from 'lucide-react'
import { createContext, useContext, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { cls } from '@runeazy/learn-engine/lib/cls'
import type { Cell, RowState } from '../../lib/home'
import { practise, practiseHref } from './doors'

/**
 * The rows of the contents move by keyboard as one list (DESIGN.md 7, contents row): one row is the tab stop, its
 * name then its flask; the arrow keys move between rows, Home and End to the first and last; Enter opens the name.
 */
export const RowCursor = createContext<{ cursor: string | undefined; setCursor: (id: string) => void }>({ cursor: undefined, setCursor: () => {} })

/** Arrow keys over a list of rows (every `.c-nm[data-row]` inside the element the handler sits on). */
export function moveByKeys(e: KeyboardEvent<HTMLElement>, setCursor: (id: string) => void) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
  const names = [...e.currentTarget.querySelectorAll<HTMLElement>('.c-nm[data-row]')]
  if (!names.length) return
  const at = names.findIndex((n) => n.contains(document.activeElement) || n.parentElement?.contains(document.activeElement))
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? names.length - 1 : Math.min(names.length - 1, Math.max(0, (at < 0 ? -1 : at) + (e.key === 'ArrowDown' ? 1 : -1)))
  e.preventDefault()
  const el = names[at < 0 && e.key === 'ArrowUp' ? 0 : to]
  setCursor(el.dataset.row!)
  el.focus()
  el.scrollIntoView({ block: 'nearest' })
}

/** The dashes of a started topic: its core in three cells (ideas, practice, quiz). */
export function CoreDashes({ cells, title }: { cells: Cell[]; title?: string }) {
  return (
    <span className="cp" title={title} role="img" aria-label={title}>
      {cells.map((c, i) => (
        <i key={i} className={c || undefined} />
      ))}
    </span>
  )
}

const CELL_WORD: Record<Cell, string> = { f: 'done', h: 'started', '': 'not yet' }
export const coreWords = (cells: Cell[]) => `Ideas ${CELL_WORD[cells[0]]}, Try it ${CELL_WORD[cells[1]]}, Quiz ${CELL_WORD[cells[2]]}`

/**
 * One row of the contents (DESIGN.md 7): the number, the name (the Understand door), its state and the flask (the
 * Practise door), two separate targets of 32 px (44 on a phone). States: default, on your road (bold), done (tick),
 * started (dashes), focused (ink ring), where you are (the highlighter), start here (an ink bar).
 */
export function TopicRow({
  id,
  number,
  name,
  sub,
  state = 'new',
  cells,
  onRoad,
  here,
  start,
  href,
  onOpen,
  openLabel,
  practiseLabel,
  className,
  lead,
  startLabel = 'Start here',
  rowKey = id,
}: {
  id: string
  /** The row's own key for the keyboard, when one topic is listed more than once. */
  rowKey?: string
  number: number
  name: ReactNode
  /** A second line under the name (By company: the topic's name). */
  sub?: string
  state?: RowState
  cells?: Cell[]
  onRoad?: boolean
  here?: boolean
  start?: boolean
  href: string
  onOpen: (e: MouseEvent) => void
  openLabel: string
  practiseLabel: string
  className?: string
  /** Something between the number and the name (By company's single systems: the logo tile). */
  lead?: ReactNode
  /** What the `start` tag says (default "Start here"). */
  startLabel?: string
}) {
  const { cursor, setCursor } = useContext(RowCursor)
  const tab = cursor === rowKey ? 0 : -1
  return (
    <div className={cls('c-row', onRoad && 'on-road', here && 'is-here', start && 'is-start', className)} onFocus={() => setCursor(rowKey)}>
      <span className="c-no">{number}</span>
      {lead}
      <a className="c-nm" href={href} data-row={rowKey} tabIndex={tab} title={openLabel} aria-label={openLabel} aria-current={here ? 'location' : undefined} onClick={onOpen}>
        {name}
        {sub && <small>{sub}</small>}
      </a>
      <span className="c-st">
        {state === 'done' ? (
          <span className="k-done" role="img" aria-label="Done">
            <Check className="ic" aria-hidden />
          </span>
        ) : state === 'started' && cells ? (
          <CoreDashes cells={cells} title={coreWords(cells)} />
        ) : start ? (
          <span className="start-tag">{startLabel}</span>
        ) : null}
      </span>
      <a className="c-door" href={practiseHref(id)} tabIndex={tab} aria-label={practiseLabel} title={practiseLabel} onClick={(e) => practise(id, e)}>
        <FlaskConical className="ic is-s" aria-hidden />
      </a>
    </div>
  )
}
