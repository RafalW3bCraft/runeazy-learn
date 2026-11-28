import { LEVELS, type Level } from '@runeazy/learn-engine/types'
import { levelRoad } from '@runeazy/learn-content/lessons/roadmaps'
import { DISTRICTS, type District } from './course'

/**
 * The Map as a floor plan: all the topics are one building drawn as an architect's plan. Each part of
 * a system is a room, each topic a piece of equipment in its own cell of a five-column grid (A to E) and as many
 * rows as the rooms need, so every topic has an address ("Load Balancer is D1"). The rooms sit in the order a request meets them, and
 * the request walks through doors in their walls. This file is the pure layout: the rooms, their cells, the doors and
 * the notes written in the empty bays. FloorPlan.tsx draws it.
 */

/** Grid columns, left to right. */
export const LETTERS = 'ABCDE'

/** Where each room lies: its band (floor of rooms), first column and how many columns it spans. */
export const ROOM_AT: Record<string, { band: number; col: number; span: number }> = {
  web: { band: 0, col: 0, span: 2 },
  edge: { band: 0, col: 2, span: 1 },
  door: { band: 0, col: 3, span: 2 },
  queues: { band: 1, col: 0, span: 2 },
  cache: { band: 1, col: 2, span: 1 },
  servers: { band: 1, col: 3, span: 2 },
  agree: { band: 2, col: 0, span: 2 },
  data: { band: 2, col: 2, span: 2 },
  run: { band: 2, col: 4, span: 1 },
  whole: { band: 3, col: 0, span: 3 },
}

/** The title block of the sheet: bottom right, in the last band, as on every drawing. */
export const TITLE_AT = { band: 3, col: 3, span: 2 }

export interface PlanCell {
  id: string
  room: string
  /** Column 0 to 4 and row 1 to 13 (the row numbers on the ruler). */
  col: number
  row: number
  /** Its grid reference: "D1". */
  ref: string
}

export interface PlanRoom {
  id: string
  name: string
  about: string
  band: number
  col: number
  span: number
  /** First item row (1 to 13) and how many item rows the room has (its band's). */
  row: number
  rows: number
  cells: PlanCell[]
  /** Its empty bays, in reading order. */
  free: { col: number; row: number }[]
}

export type DoorKind = 'request' | 'later' | 'copy' | 'signal'

/**
 * A door between two rooms: the way a request walks, and what travels through it. `at` places it along the shared
 * wall: for a door in a side wall, in item rows from the top of the band (1 = between its first and second row);
 * for a door in a floor, as a share of the shared wall's width. `through` is a room the way crosses on its floor.
 */
export interface Door {
  from: string
  to: string
  label: string
  kind: DoorKind
  at: number
  through?: string
  /** The way leaves the first room through its bottom wall, runs along the corridor below the band and enters the
   * second room through its bottom wall: for two rooms of one band that another room stands between. */
  under?: boolean
}

export const DOORS: Door[] = [
  { from: 'web', to: 'edge', label: 'look up', kind: 'request', at: 1 },
  { from: 'edge', to: 'door', label: 'route', kind: 'request', at: 1 },
  { from: 'door', to: 'servers', label: 'pass', kind: 'request', at: 0.5 },
  { from: 'servers', to: 'cache', label: 'read', kind: 'request', at: 1 },
  { from: 'cache', to: 'data', label: 'miss', kind: 'request', at: 0.5 },
  // Out of Servers' bottom wall, along the corridor under the Cache (never through it), up into Queues' bottom wall.
  { from: 'servers', to: 'queues', label: 'later', kind: 'later', at: 0, under: true },
  { from: 'data', to: 'agree', label: 'copy', kind: 'copy', at: 1 },
  { from: 'servers', to: 'run', label: 'signals', kind: 'signal', at: 0.66 },
]

export interface Plan {
  rooms: PlanRoom[]
  cells: PlanCell[]
  /** Item rows per band. */
  bands: number[]
  /** First item row (1 to 13) of each band. */
  bandRow: number[]
  rows: number
  /** Cells the way of a door crosses on a room's floor: no note is written there. */
  corridor: { col: number; row: number }[]
}

/** Lay the plan out: every topic of every room in its own cell, in the list's order, row by row across the room. */
export function layPlan(districts: District[] = DISTRICTS): Plan {
  const placed = districts.filter((d) => ROOM_AT[d.id])
  const bandCount = Math.max(...placed.map((d) => ROOM_AT[d.id].band)) + 1
  const bands = Array.from({ length: bandCount }, (_, b) =>
    Math.max(1, ...placed.filter((d) => ROOM_AT[d.id].band === b).map((d) => Math.ceil(d.topics.length / ROOM_AT[d.id].span))),
  )
  const bandRow = bands.map((_, b) => 1 + bands.slice(0, b).reduce((n, v) => n + v, 0))
  const rooms: PlanRoom[] = placed.map((d) => {
    const { band, col, span } = ROOM_AT[d.id]
    const row = bandRow[band]
    const rows = bands[band]
    const cells = d.topics.map((id, k) => {
      const c = col + (k % span)
      const r = row + Math.floor(k / span)
      return { id, room: d.id, col: c, row: r, ref: `${LETTERS[c]}${r}` }
    })
    const free: { col: number; row: number }[] = []
    for (let r = row; r < row + rows; r++) for (let c = col; c < col + span; c++) if (!cells.some((x) => x.col === c && x.row === r)) free.push({ col: c, row: r })
    return { id: d.id, name: d.name, about: d.about, band, col, span, row, rows, cells, free }
  })
  const corridor = DOORS.flatMap((door) => {
    const via = rooms.find((r) => r.id === door.through)
    if (!via) return []
    const row = via.row + Math.floor(door.at)
    return Array.from({ length: via.span }, (_, i) => ({ col: via.col + i, row }))
  })
  return { rooms, cells: rooms.flatMap((r) => r.cells), bands, bandRow, rows: bands.reduce((n, v) => n + v, 0), corridor }
}

let made: Plan | undefined
/** The plan of the course's ten rooms. Built once. */
export const plan = () => (made ??= layPlan())

/** A topic's grid reference: "D1". */
export const refOf = (id: string | null | undefined) => plan().cells.find((c) => c.id === id)?.ref

/** A note written on the floor of a room, in one of its empty bays. */
export interface PlanNote {
  kind: 'here' | 'start' | 'next' | 'entry' | 'about'
  room: string
  col: number
  row: number
}

/**
 * The notes on the floor: "You are here" (or "Start here" on a first visit) in an empty bay of the room of where you
 * are, "Next on your road" in one of the next topic's room, how a request starts in the first room, and what a room is
 * for in a room with two empty bays or more. No two notes share a bay, and none lies on a corridor.
 */
export function notesOf(p: Plan, marks: { here?: string; start?: string; next?: string }): PlanNote[] {
  const used = new Set(p.corridor.map((c) => `${c.col}:${c.row}`))
  const notes: PlanNote[] = []
  const put = (kind: PlanNote['kind'], roomId: string | undefined, near?: string) => {
    const room = p.rooms.find((r) => r.id === roomId)
    const open = room?.free.filter((f) => !used.has(`${f.col}:${f.row}`)) ?? []
    const at = p.cells.find((c) => c.id === near)
    // The bay nearest the topic it marks: in its column first, then the fewest steps away; else the first in reading order.
    const cost = (f: { col: number; row: number }) => (at ? (f.col === at.col ? 0 : 100) + Math.abs(f.row - at.row) + Math.abs(f.col - at.col) : 0)
    const bay = open.reduce<(typeof open)[number] | undefined>((best, f) => (!best || cost(f) < cost(best) ? f : best), undefined)
    if (!room || !bay) return
    used.add(`${bay.col}:${bay.row}`)
    notes.push({ kind, room: room.id, ...bay })
  }
  const roomOf = (id?: string) => p.cells.find((c) => c.id === id)?.room
  if (marks.here) put('here', roomOf(marks.here), marks.here)
  else if (marks.start) put('start', roomOf(marks.start), marks.start)
  if (marks.next && marks.next !== marks.here && marks.next !== marks.start) put('next', roomOf(marks.next), marks.next)
  put('entry', p.rooms[0]?.id)
  for (const room of p.rooms) if (room.free.filter((f) => !used.has(`${f.col}:${f.row}`)).length >= 2 && !notes.some((n) => n.room === room.id)) put('about', room.id)
  return notes
}

/**
 * The keyboard on the plan: the arrow keys move to the next topic in that direction, by grid cell. Up and down keep
 * to the column (the nearest row that has a topic, across rooms), left and right to the row; only where the column or
 * row has nothing ahead do they go to the nearest one that has; at the edge nothing moves.
 */
export function step(cells: PlanCell[], from: string, key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): string {
  const at = cells.find((c) => c.id === from)
  if (!at) return cells[0]?.id ?? from
  const vertical = key === 'ArrowUp' || key === 'ArrowDown'
  const sign = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1
  const ahead = cells.filter((c) => (vertical ? (c.row - at.row) * sign > 0 : (c.col - at.col) * sign > 0))
  if (!ahead.length) return from
  // The same column (or row) first, however far; only where it has none ahead, the nearest column (or row).
  const cost = (c: PlanCell) => (vertical ? Math.abs(c.col - at.col) * 1000 + Math.abs(c.row - at.row) : Math.abs(c.row - at.row) * 1000 + Math.abs(c.col - at.col))
  return ahead.reduce((best, c) => (cost(c) < cost(best) ? c : best)).id
}

/**
 * What a topic builds on and leads to: the topics before and after it on the first level road it is on (Beginner
 * first), as the roads are the course's own order of learning. A topic on no road has neither.
 */
export function neighbours(id: string): { level?: Level; before?: string; after?: string } {
  for (const level of LEVELS) {
    const ids = levelRoad(level).topics.filter((t) => t.lesson).map((t) => t.id)
    const i = ids.indexOf(id)
    if (i >= 0) return { level, before: ids[i - 1], after: ids[i + 1] }
  }
  return {}
}
