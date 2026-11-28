/**
 * "This scene, to scale" (DESIGN.md 4, Idea; mock-up 02): the times a scene's messages carry in their labels
 * ("1 row, 47 ms", "200 OK, 52 ms"), drawn as dimension lines to one scale. The longest is the whole of it; the
 * others sit inside it, centred, their widths true to their times. Pure: no store, no DOM.
 */

/** A time read out of a label: its words as written ("47 ms") and its length in milliseconds. */
export interface Time {
  text: string
  ms: number
}

const UNIT: Record<string, number> = { 'µs': 0.001, us: 0.001, ms: 1, s: 1000, sec: 1000, second: 1000, seconds: 1000, min: 60_000, minute: 60_000, minutes: 60_000 }
const TIME = /(?<![\d.:,])(\d+(?:\.\d+)?)\s?(µs|us|ms|seconds?|sec|s|minutes?|min)(?![\w])/g

/** Every time written in a label, in order: "200 OK, 52 ms" gives 52 ms. A clock time (12:00:00) is not a length. */
export function timesIn(label: string): Time[] {
  const out: Time[] = []
  for (const m of label.matchAll(TIME)) {
    const value = Number(m[1])
    const unit = UNIT[m[2]]
    if (!Number.isFinite(value) || !unit) continue
    out.push({ text: `${m[1]} ${m[2]}`, ms: value * unit })
  }
  return out
}

/** One dimension line: its time, what it measures, and where it starts and ends as a share of the longest (0 to 100). */
export interface Dim extends Time {
  what: string
  from: number
  to: number
}

/** A message of a scene, as much of it as the scale needs. */
export interface TimedMessage {
  label: string
  path: string[]
}

/**
 * The dimension lines of a scene, longest first, at most `max`. A time that comes back to where the scene started
 * (the first message's sender) is "the whole request"; any other is named by the part that answered it ("at the
 * Database"). Two messages with the same time make one line. Fewer than two times: no lines, as one line to scale
 * says nothing.
 */
export function scaleDims(messages: TimedMessage[], nameOf: (id: string) => string, max = 3): Dim[] {
  const start = messages[0]?.path[0]
  const seen = new Set<number>()
  const found: (Time & { what: string })[] = []
  for (const m of messages) {
    for (const t of timesIn(m.label)) {
      if (seen.has(t.ms)) continue
      seen.add(t.ms)
      const from = m.path[0]
      const to = m.path[m.path.length - 1]
      found.push({ ...t, what: to === start ? 'the whole request' : `at the ${nameOf(from)}` })
    }
  }
  if (found.length < 2) return []
  found.sort((a, b) => b.ms - a.ms)
  const longest = found[0].ms
  return found.slice(0, max).map((t) => {
    const width = longest > 0 ? (t.ms / longest) * 100 : 100
    const from = round((100 - width) / 2)
    return { ...t, from, to: round(from + width) }
  })
}

const round = (n: number) => Math.round(n * 10) / 10

/** What the dimension lines say to a screen reader: "52 ms the whole request. 47 ms at the Database." */
export const dimsSentence = (dims: Dim[]) => dims.map((d) => `${d.text} ${d.what}.`).join(' ')
