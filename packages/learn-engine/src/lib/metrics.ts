import type { Stat } from '../sim/types'

/** The steps for reading (Idea and Examples, Real system, Inside): the stage shows the system on its own, with names only. The quiz is live: it replays on the stage. */
export const READING_STEPS: readonly string[] = ['learn', 'inside', 'real']

/**
 * Whether the parts on the stage carry their live numbers right now. They do where the learner has the
 * controls to change them (Try it). On the roadmap, in a walkthrough and in the steps for reading they do not.
 */
export const showsNumbers = (s: { home: boolean; mode: string; step: string }) => !s.home && s.mode === 'playground' && !READING_STEPS.includes(s.step)

/** Where a live number's recent history is kept: one line per part and name. */
export const statKey = (stat: Pick<Stat, 'node' | 'label'>) => `${stat.node ?? ''}|${stat.label}`

/**
 * A live number as something that can be drawn on a graph. A stat that gives `num` uses it. Otherwise the first
 * number in what it shows is taken: "4 of 4" is 4, "407 ms" is 407, "43%" is 43, "v12" is 12. A stat that
 * shows words only ("connected", "idle") has nothing to draw.
 */
export function statNumber(stat: Pick<Stat, 'num' | 'value'>): number | undefined {
  if (stat.num !== undefined) return Number.isFinite(stat.num) ? stat.num : undefined
  const found = /-?\d+(?:\.\d+)?/.exec(String(stat.value).replace(/,/g, ''))
  return found ? Number(found[0]) : undefined
}

/**
 * Split what a stat shows into a number that can count up and down and the text around it: "407 ms" is
 * 407 and " ms". Text with more than one number in it ("4 of 4") is left alone: it is shown as it is.
 */
export function countable(value: string): { before: string; n: number; digits: number; after: string } | null {
  const found = /^(\D*?)(-?\d+(?:\.\d+)?)(\D*)$/.exec(value)
  if (!found) return null
  return { before: found[1], n: Number(found[2]), digits: found[2].split('.')[1]?.length ?? 0, after: found[3] }
}
