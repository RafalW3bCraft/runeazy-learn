import type { SceneNode, SimControl } from '@runeazy/learn-engine/types'
import type { RunEvent } from '../store/useAppStore'
import { shownValue } from '@runeazy/learn-engine/lib/loop'
import { plain } from '@runeazy/learn-engine/lib/text'

/**
 * The run log (DESIGN.md 3, Workbench and the Sandbox): what the visitor did to the live system and what the system
 * did, newest first, one line each in words, at the live system's own clock. Pure.
 */

/** A moment of the live system's clock as mm:ss: "00:41", "02:16". */
export function clock(t: number): string {
  const s = Math.max(0, Math.floor(t))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** A line of the run log. */
export interface RunLine {
  t: number
  text: string
  /** A line of what the learner did (a move, a preset, Break it, Reset, a guess), not of what the system did. */
  you?: boolean
}

/** What a line names: the scene's controls and parts. */
export interface Names {
  controls: readonly SimControl[]
  nodes: readonly SceneNode[]
}

const partName = (names: Names, id: string | undefined) => {
  const n = names.nodes.find((x) => x.id === id)
  return plain(n?.label ?? id ?? 'a part')
}

/** One event of the live system in words. */
export function runLine(e: RunEvent, names: Names): string {
  const c = names.controls.find((x) => x.key === e.key)
  const label = c?.label ?? e.key ?? ''
  switch (e.kind) {
    case 'set':
      if (c?.type === 'toggle') return `You turned ${label} ${shownValue(c, e.to)}`
      return `You moved ${label} ${shownValue(c, e.from)} → ${shownValue(c, e.to)}`
    case 'preset': {
      const name = e.text.split(': ').slice(1).join(': ')
      return `You set ${label} to ${name || shownValue(c, e.to)}: ${shownValue(c, e.from)} → ${shownValue(c, e.to)}`
    }
    case 'fail':
      return `You failed ${partName(names, e.key)}`
    case 'restore':
      return e.key ? `You brought back ${partName(names, e.key)}` : 'You put it all back'
    case 'reset':
      return 'You reset the system'
    case 'cross':
      return e.text
  }
}

/** The live number a crossing is about: "Cache hit rate went above 60" is about "Cache hit rate". */
const crossed = (e: RunEvent) => e.text.replace(/ went (above|below) .*$/, '')

/**
 * The events worth a line: a number that hovers at the value it is checked against crosses it back and forth, so
 * between two moves only its first crossing is kept.
 */
export function keptEvents(events: readonly RunEvent[]): RunEvent[] {
  const out: RunEvent[] = []
  let since = new Set<string>()
  for (const e of events) {
    if (e.kind !== 'cross') {
      since = new Set()
      out.push(e)
    } else if (!since.has(crossed(e))) {
      since.add(crossed(e))
      out.push(e)
    }
  }
  return out
}

/** The run log: the events and any notes of the visitor's own (a guess kept), newest first. */
export function runLog(events: readonly RunEvent[], names: Names, notes: readonly RunLine[] = []): RunLine[] {
  const lines: RunLine[] = [...keptEvents(events).map((e) => ({ t: e.t, text: runLine(e, names), you: e.kind !== 'cross' })), ...notes.map((n) => ({ ...n, you: true }))]
  // Newest first; for the same moment, the later entry first.
  return lines.map((l, i) => ({ ...l, i })).sort((a, b) => b.t - a.t || b.i - a.i).map(({ t, text, you }) => ({ t, text, you }))
}

/**
 * The lines a short run log shows: the newest `max`, but always with the learner's own latest line among them, so the
 * log stays "what you did, what the system did" when the system's crossings come thick and fast (12, 14).
 */
export function shownLines(lines: readonly RunLine[], max: number): RunLine[] {
  const top = lines.slice(0, max)
  if (max < 1 || top.some((l) => l.you)) return top
  const mine = lines.find((l) => l.you)
  return mine ? [...top.slice(0, max - 1), mine] : top
}

/** The run log as text, oldest first, for Copy. */
export const runLogText = (lines: readonly RunLine[]) =>
  [...lines]
    .reverse()
    .map((l) => `${clock(l.t)}  ${l.text}`)
    .join('\n')
