import type { SceneNode, SimConfig, SimControl } from '@runeazy/learn-engine/types'

type Slider = Extract<SimControl, { type: 'slider' }>

/** Put a value on a slider's own steps and inside its range, without the dust of floating-point sums (0.1 + 0.2). */
export const snapToStep = (c: Pick<Slider, 'min' | 'max' | 'step'>, raw: number) =>
  Math.min(c.max, Math.max(c.min, Number((Math.round((raw - c.min) / c.step) * c.step + c.min).toFixed(4))))

/**
 * Traffic in one tap. A topic whose traffic control is the slider with the key `rps` gets three levels: Quiet
 * (the least), Busy (where it starts, the topic's normal day, so one preset is on from the first screen, as 03 shows
 * Busy at 4 req/s) and Rush hour (the most, a crowd). A slider that starts at its least has no room for both: there
 * Busy sits two fifths of the way to the top.
 */
export function trafficPresets(sim: SimConfig | undefined): { control: Slider; levels: { name: string; value: number }[] } | null {
  const control = sim?.controls?.find((c) => c.key === 'rps')
  if (!control || control.type !== 'slider' || control.max <= control.default) return null
  const above = snapToStep(control, control.default + (control.max - control.default) * 0.4)
  const busy = control.default > control.min ? control.default : Math.max(above, snapToStep(control, control.default + control.step))
  return {
    control,
    levels: [
      { name: 'Quiet', value: control.min },
      { name: 'Busy', value: busy },
      { name: 'Rush hour', value: control.max },
    ],
  }
}

/** A "Break it" button of the toolbar (DESIGN.md 4, failure actions): its words and the parts it can take down. */
export interface FailAction {
  /** "Fail cache", "Fail database", "Fail a server". */
  label: string
  /** The parts it acts on: one, or a group of the same kind (it takes down one of them that is up). */
  parts: string[]
}

/** The first word of a part's name, small, without brackets: "CACHE (REDIS)" is "cache", "SERVER A" is "server". */
const shortName = (label: string | undefined, id: string) => (label ?? id).replace(/\(.*?\)/g, '').trim().split(/\s+/)[0].toLowerCase()

/**
 * The parts of the live system that can fail, as Break it buttons, in the scene's order: one button per part ("Fail
 * cache"), or one per group of parts of the same kind ("Fail a server"). Parts only drawn in examples are left out.
 */
export function failActions(nodes: readonly Pick<SceneNode, 'id' | 'type' | 'label' | 'failable' | 'walkOnly'>[]): FailAction[] {
  const failable = nodes.filter((n) => n.failable && !n.walkOnly)
  const out: FailAction[] = []
  const seen = new Set<string>()
  for (const n of failable) {
    if (seen.has(n.type)) continue
    seen.add(n.type)
    const group = failable.filter((x) => x.type === n.type)
    const word = shortName(n.label, n.id)
    out.push({ label: group.length > 1 ? `Fail a ${word}` : `Fail ${word}`, parts: group.map((x) => x.id) })
  }
  return out
}

/** Characters of option names a segmented choice can hold in a strip card; longer choices, or more than three options, are a menu instead. */
export const SEG_CHARS = 36

/** A choice whose option names are too long for a segmented control in a card: drawn as a menu (a select). */
export const selectAsMenu = (c: SimControl) => c.type === 'select' && (c.options.length > 3 || c.options.reduce((n, [, label]) => n + label.length, 0) > SEG_CHARS)

/**
 * How wide a control card is in the strip, as a share of a grid row: a switch is narrow, a slider takes one share,
 * a slider with presets more (the presets sit in its head), a choice by its options. A switch with a long name wraps.
 */
export function cardWeight(c: SimControl, presets: boolean): number {
  if (c.type === 'toggle') return c.label.length > 18 ? 1 : 0.66
  if (c.type === 'select') return selectAsMenu(c) ? 1 : Math.min(1.5, 0.5 + 0.45 * c.options.length)
  return presets ? 1.32 : 1
}
