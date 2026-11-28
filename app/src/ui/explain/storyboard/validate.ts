import { TONES } from '@runeazy/learn-content/lessons/explain/spec'
import { SHAPES, SURFACES, storyAt, type Point, type StoryboardSpec } from '@runeazy/learn-content/lessons/explain/storyboardModel'

export function storyProblems(spec: StoryboardSpec): string[] {
  const issues: string[] = []
  const { surface, parts, links, comparison } = spec.setup
  const ids = new Set(parts.map(part => part.id))
  const check = (valid: boolean, issue: string) => { if (!valid) issues.push(issue) }
  const position = ([x, y]: Point, width: number) => Number.isFinite(x) && Number.isFinite(y) && x >= 24 && x <= width - 24 && y >= 28 && y <= (width === 400 ? 332 : 380)
  const text = (value: string, max: number) => Boolean(value?.trim()) && value.length <= max
  const endpoints = (from: string, to: string) => from !== to && ids.has(from) && ids.has(to)

  check(SURFACES.includes(surface), `unknown surface ${surface}`)
  check(parts.length >= 2 && parts.length <= 12 && ids.size === parts.length, 'use 2 to 12 distinct parts')
  parts.forEach(part => {
    check(Boolean(part.id) && text(part.label, 28) && text(part.detail, 260), `part ${part.id} needs a label and explanation`)
    check(SHAPES.includes(part.shape), `${part.id} has an unknown shape`)
    check(position(part.at, 900) && (!part.small || position(part.small, 400)), `${part.id} is outside the drawing`)
    check(!part.mapAt || (surface === 'world' && position(part.mapAt, 900)), `${part.id} has an invalid map anchor`)
  })
  for (const [from, to] of links ?? []) check(endpoints(from, to), `unknown or repeated link endpoint ${from} → ${to}`)
  if (comparison) {
    check(text(comparison.action, 52) && Boolean(comparison.beats?.[comparison.step]),
      'a comparison needs an action and an alternate at its starting beat')
    Object.keys(comparison.beats ?? {}).forEach(key => {
      check(/^[1-9]\d*$/.test(key) && Number(key) >= comparison.step && Number(key) <= spec.steps.length,
        `comparison has an unknown or early beat ${key}`)
    })
  }

  for (let step = 0; step < spec.steps.length; step++) {
    for (const compare of comparison?.beats?.[step + 1] ? [false, true] : [false]) {
      const beat = storyAt(spec, step, compare)
      const at = `beat ${step + 1}${compare ? ' (comparison)' : ''}`
      check(text(beat.title, 70), `${at} needs a short title`)
      check((beat.focus ?? []).every(id => ids.has(id)), `${at} focuses an unknown part`)
      for (const [id, state] of Object.entries(beat.states ?? {})) {
        check(ids.has(id) && text(state.text, 34) && (!state.tone || TONES.includes(state.tone)), `${at} has an invalid state for ${id}`)
      }
      for (const move of beat.moves ?? []) {
        check(endpoints(move.from, move.to) && text(move.label, 54) && (!move.tone || TONES.includes(move.tone)), `${at} has an invalid movement from ${move.from} to ${move.to}`)
      }
      if (beat.result) check(text(beat.result.label, 36) && text(beat.result.value, 36), `${at} needs a readable result`)
    }
  }
  return issues
}
