import { describe, expect, it } from 'vitest'
import { COURSE, DISTRICTS } from '../src/lib/course'
import { DOORS, LETTERS, layPlan, neighbours, notesOf, plan, refOf, ROOM_AT, step, TITLE_AT } from '../src/lib/floorPlan'

/** The Map as a floor plan: every topic has its own cell in its own room, and nothing on the sheet covers anything else. */
describe('the floor plan', () => {
  const p = plan()
  const key = (c: { col: number; row: number }) => `${c.col}:${c.row}`

  it('places every topic of the course once, in the room of its part of a system', () => {
    const ids = p.cells.map((c) => c.id)
    expect([...ids].sort()).toEqual(COURSE.map((t) => t.id).sort())
    expect(new Set(ids).size).toBe(ids.length)
    for (const d of DISTRICTS) for (const id of d.topics) expect(p.cells.find((c) => c.id === id)?.room, id).toBe(d.id)
  })

  it('gives every topic a cell of its own: no two names share a bay, so no two labels overlap', () => {
    const cells = p.cells.map(key)
    expect(new Set(cells).size).toBe(cells.length)
    const refs = p.cells.map((c) => c.ref)
    expect(new Set(refs).size).toBe(refs.length)
    for (const c of p.cells) expect(c.ref).toBe(`${LETTERS[c.col]}${c.row}`)
  })

  it('keeps each topic inside its room, and the rooms and the title block apart', () => {
    const boxes = [
      ...p.rooms.map((r) => ({ id: r.id, c0: r.col, c1: r.col + r.span, r0: r.row, r1: r.row + r.rows })),
      { id: 'title block', c0: TITLE_AT.col, c1: TITLE_AT.col + TITLE_AT.span, r0: p.bandRow[TITLE_AT.band], r1: p.bandRow[TITLE_AT.band] + p.bands[TITLE_AT.band] },
    ]
    for (const r of p.rooms)
      for (const c of r.cells) {
        expect(c.col >= r.col && c.col < r.col + r.span, `${c.id} column`).toBe(true)
        expect(c.row >= r.row && c.row < r.row + r.rows, `${c.id} row`).toBe(true)
      }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const apart = a.c1 <= b.c0 || b.c1 <= a.c0 || a.r1 <= b.r0 || b.r1 <= a.r0
        expect(apart, `${a.id} and ${b.id}`).toBe(true)
      }
    for (const b of boxes) expect(b.c1 <= LETTERS.length && b.r1 <= p.rows + 1, b.id).toBe(true)
  })

  it('reads in the list order inside each room, row by row', () => {
    for (const r of p.rooms) {
      const order = [...r.cells].sort((a, b) => a.row - b.row || a.col - b.col).map((c) => c.id)
      expect(order).toEqual(DISTRICTS.find((d) => d.id === r.id)!.topics)
    }
  })

  it('sizes the ruler without changing addresses near the start', () => {
    expect(p.rows).toBe(208)
    expect(refOf('load-balancer')).toBe('D1')
    expect(refOf('cdn')).toBe('C2')
    expect(refOf('caching')).toBe('C11')
  })

  it('makes room for any number of topics: a room with more grows its band', () => {
    const big = layPlan(DISTRICTS.map((d) => (d.id === 'edge' ? { ...d, topics: [...d.topics, ...Array.from({ length: 14 }, (_, i) => `x${i}`)] } : d)))
    expect(big.bands[0]).toBe(22)
    const cells = big.cells.map(key)
    expect(new Set(cells).size).toBe(cells.length)
  })

  it('opens every door between two rooms that touch, and every door says what goes through it', () => {
    for (const d of DOORS) {
      expect(ROOM_AT[d.from], d.from).toBeDefined()
      expect(ROOM_AT[d.to], d.to).toBeDefined()
      expect(d.label.length).toBeGreaterThan(2)
    }
  })

  it('writes notes in empty bays only, never two in one bay and never on a corridor', () => {
    for (const marks of [{ here: 'caching', next: 'cdn' }, { start: 'client-server', next: 'dns' }, { here: 'load-balancer', next: 'sql-nosql' }, {}]) {
      const notes = notesOf(p, marks)
      const bays = notes.map(key)
      expect(new Set(bays).size).toBe(bays.length)
      for (const n of notes) {
        expect(p.cells.some((c) => key(c) === key(n)), `${n.kind} on a topic`).toBe(false)
        expect(p.corridor.some((c) => key(c) === key(n)), `${n.kind} on a corridor`).toBe(false)
        const room = p.rooms.find((r) => r.id === n.room)!
        expect(room.free.some((f) => key(f) === key(n))).toBe(true)
      }
    }
    // A room with an empty bay takes its own notes. (A full room, like Cache or Names and the edge, has none to give.)
    const notes = notesOf(p, { here: 'pub-sub', next: 'load-balancer' })
    expect(notes.find((n) => n.kind === 'here')?.room).toBe('queues')
    expect(notes.find((n) => n.kind === 'next')?.room).toBe('door')
  })

  it('writes You are here and Start here in the open bay nearest their topic', () => {
    const dist = (a: { col: number; row: number }, b: { col: number; row: number }) => (a.col === b.col ? 0 : 100) + Math.abs(a.row - b.row) + Math.abs(a.col - b.col)
    for (const c of p.cells)
      for (const kind of ['here', 'start'] as const) {
        const n = notesOf(p, { [kind]: c.id }).find((x) => x.kind === kind)
        if (!n) continue
        const room = p.rooms.find((r) => r.id === c.room)!
        const open = room.free.filter((f) => !p.corridor.some((k) => key(k) === key(f)))
        expect(Math.min(...open.map((f) => dist(f, c))), `${kind} ${c.id}`).toBe(dist(n, c))
      }
  })

  it('moves by grid cell with the arrow keys', () => {
    expect(step(p.cells, 'load-balancer', 'ArrowRight')).toBe('rate-limiting')
    expect(step(p.cells, 'load-balancer', 'ArrowDown')).toBe('api-gateway')
    expect(step(p.cells, 'load-balancer', 'ArrowLeft')).toBe('dns')
    expect(step(p.cells, 'client-server', 'ArrowUp')).toBe('client-server')
    expect(step(p.cells, 'safe-deploys', 'ArrowDown')).toBe('sticky-sessions')
    // Down follows the Cache column, then crosses from its final entry into Databases.
    expect(step(p.cells, 'caching', 'ArrowDown')).toBe('cache-invalidation')
    expect(step(p.cells, 'multi-level-cache', 'ArrowDown')).toBe('http-caching')
    expect(step(p.cells, 'eviction-policies', 'ArrowDown')).toBe('redis-use-strings-and-counters')
    expect(step(p.cells, 'redis-inside-the-cluster-bus-and-gossip', 'ArrowDown')).toBe('replication')
    expect(step(p.cells, 'replication', 'ArrowUp')).toBe('redis-inside-the-cluster-bus-and-gossip')
    // From every topic, every key lands on a topic.
    for (const c of p.cells) for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] as const) expect(p.cells.some((x) => x.id === step(p.cells, c.id, k))).toBe(true)
  })

  it('never sends a door through a room: the later way runs under the band', () => {
    for (const d of DOORS) expect(d.through, `${d.from} to ${d.to}`).toBeUndefined()
    expect(p.corridor).toEqual([])
  })

  it('knows what a topic builds on and leads to from the roads', () => {
    const n = neighbours('load-balancer')
    expect(n.level).toBeDefined()
    expect(n.before ?? n.after).toBeDefined()
    expect(n.before).not.toBe('load-balancer')
  })
})
