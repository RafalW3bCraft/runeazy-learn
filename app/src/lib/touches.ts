import type { InsideBox, InsideItem, InsideStep, InsideView } from '@runeazy/learn-engine/types'
import { insideStates, stepLines } from './inside'

/**
 * What the code of an Inside step touches (DESIGN.md 4, Inside: "Line 3 touches" in the strip), and which line of
 * the code the view's source link documents ("Line 8 uses SET: Redis docs"). Both are worked out from the step's
 * `set`, `bad`, `line` and `flow` and the view's `code` and `real`: no words are written for them.
 */

/** One thing a line touches: "reads key = product:42", "asks Redis GET product:42", "writes hit = nil, a miss". */
export interface Touch {
  verb: 'reads' | 'asks' | 'writes' | 'adds' | 'removes' | 'sets'
  /** The box it is in, by its short name ("Redis"), where that is needed to say which. */
  where?: string
  /** The variable, key or command, drawn in mono. */
  name: string
  /** Its value after the step. */
  value?: string
  /** The value is the slow path: nil, a miss, not found. Drawn in the slow ink, never green (DESIGN.md 5). */
  slow?: boolean
  /** Several items of one box, named together: `name` lists them ("product:7, cart:li and 2 more"). */
  count?: number
}

export interface Touches {
  /** "Line 3 touches", "Lines 6 and 7 touch", "This step touches". */
  head: string
  touches: Touch[]
}

/** A value that says "nothing there": the slow path, never an answer. */
export const isNil = (value: string | undefined) => !!value && /^\(?(nil|null|none|undefined)\)?$|\bnot (found|here|there)\b|^miss\b/i.test(value.trim())

/** The short name of a box: what its label says before a colon ("Redis: what the cache holds" is "Redis"), or the whole label. */
export function boxName(box: InsideBox): string {
  const at = box.label.indexOf(':')
  return (at > 0 ? box.label.slice(0, at) : box.label).trim()
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** `name` is used as a word in `code` (an identifier, not part of a longer one). */
const usedIn = (code: string, name: string) => !!name && new RegExp(`(^|[^\\w$])${escape(name)}($|[^\\w$])`).test(code)

/** "Line 3", "Lines 6 and 7", "Lines 6 to 9" for a step's lines; undefined when it names none. */
export function linesName(step: InsideStep | undefined): string | undefined {
  const lines = [...stepLines(step)].sort((a, b) => a - b)
  if (!lines.length) return undefined
  if (lines.length === 1) return `Line ${lines[0]}`
  if (lines.length === 2) return `Lines ${lines[0]} and ${lines[1]}`
  return `Lines ${lines[0]} to ${lines[lines.length - 1]}`
}

const MAX = 4
/** About as many characters as one line of the strip holds at 1280 x 720. */
export const BUDGET = 110

/**
 * What step `at` of a view touches, in the order a reader meets it: what it reads (variables its lines use and do not
 * change, and items in play that do not change), what it asks another part (`flow` asks), then what it writes, adds,
 * removes or sets. At most four, so the sentence keeps to one line of the strip.
 */
export function touchesOf(view: InsideView, at: number): Touches {
  const step = view.steps[at]
  const states = insideStates(view)
  const now = states[at] ?? {}
  const before = at > 0 ? (states[at - 1] ?? {}) : Object.fromEntries(view.boxes.map((b) => [b.id, b.kind === 'meter' ? 0 : []]))
  const lines = stepLines(step)
  const code = view.code ? view.code.text.split('\n').filter((_, i) => lines.has(i + 1)).join('\n') : ''
  const inPlay = new Set([...(step?.hi ?? []), ...(step?.bad ?? [])])
  const reads: Touch[] = []
  const writes: Touch[] = []
  const slowWord = step && /\bmiss(es)?\b/i.test(step.text) ? ', a miss' : ''
  const valueOf = (item: InsideItem): Pick<Touch, 'value' | 'slow'> => {
    if (item.sub === undefined) return {}
    const slow = isNil(item.sub)
    return { value: slow ? `${item.sub}${slowWord}` : item.sub, slow }
  }
  for (const box of view.boxes) {
    const was = before[box.id]
    const is = now[box.id]
    if (box.kind === 'meter') {
      if (typeof is === 'number' && is !== was) writes.push({ verb: 'sets', name: boxName(box), value: `${is}${box.unit ? ` ${box.unit}` : ''}` })
      continue
    }
    const old = Array.isArray(was) ? was : []
    const items = Array.isArray(is) ? is : []
    const where = box.kind === 'vars' ? undefined : boxName(box)
    for (const item of items) {
      const prior = old.find((o) => o.id === item.id)
      const changed = prior && (prior.text !== item.text || prior.sub !== item.sub)
      // What the stores hold at the first step was there before the code ran: it is read, not written.
      if (!prior && at === 0 && box.kind !== 'vars') {
        if (inPlay.has(item.id)) reads.push({ verb: 'reads', where, name: item.text, ...valueOf(item) })
      } else if (!prior) writes.push({ verb: box.kind === 'vars' ? 'writes' : 'adds', where, name: item.text, ...valueOf(item) })
      else if (changed) writes.push({ verb: 'writes', where, name: item.text, ...valueOf(item) })
      else if (box.kind === 'vars' ? usedIn(code, item.text) : inPlay.has(item.id)) reads.push({ verb: 'reads', where, name: item.text, ...valueOf(item) })
    }
    for (const item of old) if (!items.some((n) => n.id === item.id)) writes.push({ verb: 'removes', where, name: item.text })
  }
  const asks: Touch[] = (step?.flow ?? [])
    .filter((f) => f.kind === 'ask')
    .map((f) => {
      const box = view.boxes.find((b) => b.id === f.to)
      return { verb: 'asks' as const, where: box ? boxName(box) : f.to, name: f.label }
    })
  // Several adds, removes or writes to one box are said together, so the sentence keeps to one line.
  const grouped: Touch[] = []
  for (const t of writes) {
    const same = writes.filter((w) => w.verb === t.verb && w.where === t.where && t.where !== undefined && t.verb !== 'sets')
    if (same.length < 2) grouped.push(t)
    else if (same[0] === t) {
      const names = same.map((w) => w.name)
      grouped.push({ verb: t.verb, where: t.where, name: names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`, count: names.length })
    }
  }
  writes.splice(0, writes.length, ...grouped)
  // Reads of one box, too.
  const readsGrouped: Touch[] = []
  for (const t of reads) {
    const same = reads.filter((r) => r.where === t.where && t.where !== undefined)
    if (same.length < 2) readsGrouped.push(t)
    else if (same[0] === t) {
      const names = same.map((r) => r.name)
      readsGrouped.push({ verb: 'reads', where: t.where, name: names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`, count: names.length })
    }
  }
  reads.splice(0, reads.length, ...readsGrouped)
  const name = linesName(step)
  const head = name ? `${name} ${name.startsWith('Lines') ? 'touch' : 'touches'}` : 'This step touches'
  // Writes are the point of a step: keep them, and give way on reads first.
  const keepWrites = writes.slice(0, MAX)
  const keepAsks = asks.slice(0, Math.max(0, MAX - keepWrites.length))
  const keepReads = reads.slice(0, Math.max(0, MAX - keepWrites.length - keepAsks.length))
  const out = { head, touches: [...keepReads, ...keepAsks, ...keepWrites] }
  // One line of the strip holds about 110 characters: reads give way first, then asks.
  while (touchesSentence(out).length > BUDGET && out.touches.length > 1) {
    const i = out.touches.findIndex((t) => t.verb === 'reads')
    const j = i >= 0 ? i : out.touches.findIndex((t) => t.verb === 'asks')
    out.touches.splice(j >= 0 ? j : out.touches.length - 1, 1)
  }
  return out
}

/** One touch in words: "reads key = product:42", "asks Redis GET product:42", "adds Redis product:42 = ...". */
export function touchWords(t: Touch): string {
  const where = t.where && t.verb !== 'sets' ? `${t.where} ` : ''
  if (t.verb === 'sets') return `sets ${t.name} to ${t.value}`
  if (t.count) return `${t.verb} ${t.count} ${t.verb === 'removes' ? 'from' : t.verb === 'adds' ? 'to' : 'in'} ${t.where}: ${t.name}`
  if (t.verb === 'asks' || t.verb === 'removes') return `${t.verb} ${where}${t.name}`
  return `${t.verb} ${where}${t.name}${t.value !== undefined ? ` = ${t.value}` : ''}`
}

/** The whole line as one sentence: "Line 3 touches: reads key = product:42, asks Redis GET product:42, writes hit = nil, a miss". */
export function touchesSentence(t: Touches): string {
  return t.touches.length ? `${t.head}: ${t.touches.map(touchWords).join(', ')}` : `${t.head} nothing that is drawn`
}

/** The line of the code a view's source link documents, and how the link names it. */
export interface SourceLine {
  /** The line, counted from 1; undefined when no line of the code uses what the source is about. */
  line?: number
  /** What the source documents: "SET", "activeExpireCycle()". */
  what?: string
  /** The source's own short name: "Redis docs", "expire.c". */
  source: string
  /** "Line 8 uses SET: Redis docs", "Line 16 is activeExpireCycle(): expire.c", or just the source. */
  text: string
}

/** The source's short name: the label before a colon ("Redis docs"), or a path's file name ("expire.c"). */
export function sourceName(label: string): string {
  const at = label.indexOf(':')
  if (at > 0) return label.slice(0, at).trim()
  const path = label.trim().split('/')
  return path[path.length - 1] || label.trim()
}

/**
 * Which line of the view's code its source documents (DESIGN.md 12.4: "the source link names the line whose call it
 * documents"). What the source is about is read from its label and text: functions written with () first
 * ("activeExpireCycle()"), then commands in capitals ("the SET command"). The first line of the code that uses one of
 * them is the line; a line that defines it ("function activeExpireCycle(") is said with "is".
 */
export function sourceLine(view: InsideView): SourceLine | undefined {
  const real = view.real
  if (!real) return undefined
  const source = sourceName(real.label)
  const lines = view.code?.text.split('\n') ?? []
  const words = `${real.label} ${real.text}`
  const calls = [...words.matchAll(/([A-Za-z_][\w:]*(?:->|\.)?[\w]*)\(\)/g)].map((m) => m[1].split(/->|\.|::/).pop()!).filter(Boolean)
  const commands = [...words.matchAll(/(?:^|[^\w-])([A-Z][A-Z0-9]{1,})(?![\w-])/g)].map((m) => m[1])
  const seen = new Set<string>()
  const candidates = [...calls.map((c) => ({ c, call: true })), ...commands.map((c) => ({ c, call: false }))].filter(({ c }) => !seen.has(c) && !!seen.add(c))
  for (const { c, call } of candidates) {
    const find = call ? new RegExp(`(^|[^\\w$])${escape(c)}\\s*\\(`) : new RegExp(`(^|[^\\w$])${escape(c)}($|[^\\w$])`, 'i')
    const i = lines.findIndex((l) => find.test(l.replace(/\/\/.*$|#.*$/, '')))
    if (i < 0) continue
    const what = call ? `${c}()` : c
    const defines = call && new RegExp(`\\b(function|def|func|fn|void|int|static)\\s+\\**${escape(c)}\\s*\\(`).test(lines[i])
    return { line: i + 1, what, source, text: `Line ${i + 1} ${defines ? 'is' : 'uses'} ${what}: ${source}` }
  }
  return { source, text: real.label }
}
