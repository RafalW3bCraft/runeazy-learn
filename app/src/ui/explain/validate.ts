import { slotsAt } from './state'
import { storyProblems } from './storyboard/validate'
import { placeTree } from './kinds'
import { KINDS, LIMITS, TONES, markText, markTone, type ExplainSpec, type Mark, type Tone, type TreeNode } from '@runeazy/learn-content/lessons/explain/spec'

/**
 * What is wrong with an explainer, if anything (spec.ts is the format): its idea is one of `ideas`, its kind and tones
 * exist, it names only the actors, nodes, rows, bars and lanes it set up, and every text keeps within the limits the
 * pictures are laid out for. Used by the tests of explain.json and hook.json. Empty when all is well.
 */
export function problems(spec: ExplainSpec, ideas: string[]): string[] {
  const out: string[] = []
  const say = (cond: boolean, what: string) => {
    if (!cond) out.push(what)
  }
  const fits = (text: string | undefined, max: number, what: string) => say(text === undefined || (text.length > 0 && text.length <= max), `${what} "${text}" is empty or over ${max}`)
  const tone = (t: Tone | undefined, what: string) => say(t === undefined || TONES.includes(t), `${what}: tone ${t}`)
  const mark = (m: Mark, max: number, what: string) => {
    fits(markText(m), max, what)
    tone(markTone(m), what)
  }
  say(ideas.includes(spec.idea), `no idea "${spec.idea}" in this topic (${ideas.join(', ')})`)
  say(KINDS.includes(spec.kind), `kind ${spec.kind}`)
  fits(spec.title, LIMITS.title, 'title')
  say(spec.steps.length >= 4 && spec.steps.length <= 9, `${spec.steps.length} steps (4 to 9)`)
  spec.steps.forEach((s, i) => fits(s.say, LIMITS.say, `step ${i + 1} say`))
  const unique = (ids: string[], what: string) => say(new Set(ids).size === ids.length, `${what} ids repeat`)
  switch (spec.kind) {
    case 'storyboard': {
      out.push(...storyProblems(spec))
      break
    }
    case 'sequence': {
      const ids = spec.setup.actors.map((a) => a.id)
      unique(ids, 'actor')
      say(ids.length >= 2 && ids.length <= 5, `${ids.length} actors (2 to 5)`)
      spec.setup.actors.forEach((a) => fits(a.label, LIMITS.actor, 'actor'))
      spec.steps.forEach((s, i) => {
        for (const m of s.msgs ?? []) {
          say(ids.includes(m.from) && ids.includes(m.to), `step ${i + 1}: message ${m.from} to ${m.to}`)
          fits(m.label, LIMITS.msg, `step ${i + 1} message`)
          tone(m.tone, `step ${i + 1} message`)
        }
        if (s.note) {
          say(ids.includes(s.note.at), `step ${i + 1}: note at ${s.note.at}`)
          fits(s.note.text, LIMITS.note, `step ${i + 1} note`)
        }
        for (const [k, v] of Object.entries(s.mark ?? {})) {
          say(ids.includes(k), `step ${i + 1}: mark ${k}`)
          tone(v, `step ${i + 1} mark`)
        }
      })
      break
    }
    case 'nodes': {
      const ids = spec.setup.nodes.map((n) => n.id)
      unique(ids, 'node')
      say(ids.length >= 2 && ids.length <= 8, `${ids.length} nodes (2 to 8)`)
      say(!spec.setup.layout || ['circle', 'row', 'tiers'].includes(spec.setup.layout), `layout ${spec.setup.layout}`)
      if (spec.setup.layout === 'tiers') for (const n of spec.setup.nodes) say(typeof n.tier === 'number', `node ${n.id} has no tier`)
      if (spec.setup.layout === 'tiers') {
        const perTier = new Map<number, number>()
        for (const n of spec.setup.nodes) perTier.set(n.tier ?? 0, (perTier.get(n.tier ?? 0) ?? 0) + 1)
        for (const [tier, n] of perTier) say(n <= 5, `tier ${tier} has ${n} nodes (at most 5)`)
      }
      if (spec.setup.layout === 'row') say(ids.length <= 5, `${ids.length} nodes in a row (at most 5)`)
      spec.setup.nodes.forEach((n) => fits(n.label, LIMITS.node, 'node'))
      for (const [a, b] of spec.setup.links ?? []) say(ids.includes(a) && ids.includes(b), `link ${a}-${b}`)
      spec.steps.forEach((s, i) => {
        for (const [k, v] of Object.entries(s.state ?? {})) {
          say(ids.includes(k), `step ${i + 1}: state ${k}`)
          tone(v, `step ${i + 1} state`)
        }
        for (const [k, v] of Object.entries(s.badge ?? {})) {
          say(ids.includes(k), `step ${i + 1}: badge ${k}`)
          say(v.length <= LIMITS.badge, `step ${i + 1}: badge "${v}" over ${LIMITS.badge}`)
        }
        for (const a of s.arrows ?? []) {
          say(ids.includes(a.from) && ids.includes(a.to) && a.from !== a.to, `step ${i + 1}: arrow ${a.from} to ${a.to}`)
          fits(a.label, LIMITS.arrow, `step ${i + 1} arrow`)
          tone(a.tone, `step ${i + 1} arrow`)
        }
      })
      break
    }
    case 'slots': {
      const ids = spec.setup.rows.map((r) => r.id)
      unique(ids, 'row')
      say(ids.length >= 1 && ids.length <= 4, `${ids.length} rows (1 to 4)`)
      spec.setup.rows.forEach((r) => {
        fits(r.label, LIMITS.rowLabel, 'row')
        say(r.size >= 1 && r.size <= 10, `row ${r.id} size ${r.size}`)
      })
      spec.steps.forEach((s, i) => {
        for (const [k, items] of Object.entries(s.rows ?? {})) {
          const row = spec.setup.rows.find((r) => r.id === k)
          say(Boolean(row), `step ${i + 1}: row ${k}`)
          if (row) say(items.length <= row.size + 1, `step ${i + 1}: ${items.length} items in ${k} of ${row.size}`)
          items.forEach((m) => mark(m, LIMITS.item, `step ${i + 1} item`))
          say(new Set(items.map(markText)).size === items.length, `step ${i + 1}: row ${k} repeats an item (each item text must be unique in its row)`)
        }
        const { unavailable, rows } = slotsAt(spec, i)
        if (s.unavailable) unique(s.unavailable, `step ${i + 1} unavailable row`)
        for (const id of unavailable) {
          say(ids.includes(id), `step ${i + 1}: unavailable row ${id} is unknown`)
          say(!rows[id]?.length, `step ${i + 1}: unavailable row ${id} still has items`)
        }
        if (s.event) mark(s.event, LIMITS.event, `step ${i + 1} event`)
      })
      break
    }
    case 'bars': {
      const ids = spec.setup.bars.map((b) => b.id)
      unique(ids, 'bar')
      say(ids.length >= 1 && ids.length <= 5, `${ids.length} bars (1 to 5)`)
      spec.setup.bars.forEach((b) => {
        fits(b.label, LIMITS.barLabel, 'bar')
        say(b.max > 0, `bar ${b.id} max ${b.max}`)
        say(!b.unit || b.unit.length <= 8, `bar ${b.id} unit "${b.unit}"`)
      })
      spec.steps.forEach((s, i) => {
        for (const [k, v] of Object.entries(s.values ?? {})) {
          say(ids.includes(k), `step ${i + 1}: value ${k}`)
          say(typeof v === 'number' && Number.isFinite(v) && v >= 0, `step ${i + 1}: value ${k} = ${v}`)
        }
        for (const [k, v] of Object.entries(s.tones ?? {})) {
          say(ids.includes(k), `step ${i + 1}: tone of ${k}`)
          tone(v, `step ${i + 1} bar`)
        }
        fits(s.note, LIMITS.line, `step ${i + 1} note`)
      })
      break
    }
    case 'grid': {
      const { cols, rows } = spec.setup
      const wraps = spec.setup.layout === 'table' || spec.setup.layout === 'comparison'
      say(cols.length >= 1 && cols.length <= 6, `${cols.length} columns (1 to 6)`)
      say(rows.length >= 1 && rows.length <= 7, `${rows.length} rows (1 to 7)`)
      unique(rows, 'row head')
      fits(spec.setup.rowHeading, LIMITS.head, 'row heading')
      cols.forEach((c) => fits(c, LIMITS.head, 'column head'))
      rows.forEach((r) => fits(r, wraps ? 80 : LIMITS.head, 'row head'))
      say(spec.steps.some((s) => s.cells), 'no step sets the cells')
      spec.steps.forEach((s, i) => {
        if (s.cells) {
          say(s.cells.length === rows.length && s.cells.every((r) => r.length === cols.length), `step ${i + 1}: cells are not ${rows.length} x ${cols.length}`)
          s.cells.flat().forEach((m) => {
            const text = markText(m)
            const limit = wraps ? 80 : LIMITS.cell
            say(text.length <= limit, `step ${i + 1}: cell "${text}" over ${limit}`)
            tone(markTone(m), `step ${i + 1} cell`)
          })
        }
        fits(s.note, LIMITS.line, `step ${i + 1} note`)
      })
      break
    }
    case 'timeline': {
      const { lanes, from, to, unit, cursorLabel } = spec.setup
      const ids = lanes.map((l) => l.id)
      unique(ids, 'lane')
      say(ids.length >= 1 && ids.length <= 5, `${ids.length} lanes (1 to 5)`)
      lanes.forEach((l) => fits(l.label, LIMITS.lane, 'lane'))
      say(to > from, `axis ${from} to ${to}`)
      say(unit.length > 0 && unit.length <= 6, `unit "${unit}"`)
      fits(cursorLabel, LIMITS.span, 'cursor label')
      spec.steps.forEach((s, i) => {
        for (const e of s.events ?? []) {
          say(ids.includes(e.lane), `step ${i + 1}: lane ${e.lane}`)
          say(e.at >= from && e.at <= to && (e.to === undefined || (e.to > e.at && e.to <= to)), `step ${i + 1}: event "${e.label}" at ${e.at}${e.to !== undefined ? `-${e.to}` : ''} outside ${from}-${to}`)
          fits(e.label, LIMITS.span, `step ${i + 1} event`)
          tone(e.tone, `step ${i + 1} event`)
        }
        if (s.now !== undefined) say(s.now >= from && s.now <= to, `step ${i + 1}: now ${s.now}`)
      })
      break
    }
    case 'tree': {
      say(spec.steps.some((s) => s.tree), 'no step sets the tree')
      const check = (n: TreeNode, level: number, i: number) => {
        fits(n.label, LIMITS.treeLabel, `step ${i + 1} tree node`)
        tone(n.tone, `step ${i + 1} tree node`)
        say(level < 4, `step ${i + 1}: tree deeper than 4 levels`)
        for (const c of n.children ?? []) check(c, level + 1, i)
      }
      spec.steps.forEach((s, i) => {
        if (s.tree) {
          check(s.tree, 0, i)
          say(placeTree(s.tree).leaves <= 12, `step ${i + 1}: more than 12 leaves`)
        }
        fits(s.note, LIMITS.line, `step ${i + 1} note`)
      })
      break
    }
  }
  return out
}
