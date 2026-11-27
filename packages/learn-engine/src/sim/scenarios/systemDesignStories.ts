import type { Tone } from '../types'
import { COLORS } from '../types'
import type { SystemDesignTopic } from './systemDesignModels'

/** What the sliders give a story: the two inputs and the measured result of the topic's model. */
export interface Reading {
  x: number
  y: number
  value: number
}

type Color = keyof typeof COLORS
type Text = string | ((r: Reading, i: number) => string)

/** One kind of trip through the topic's own parts, repeated `times(r)` in each round of the live system. */
export interface StoryFlow {
  hops: string[]
  color: Color
  times: (r: Reading) => number
  tag?: Text
  /** Travel back along the same hops, as an answer. */
  back?: boolean
  backColor?: Color
  backTag?: Text
  /** Refused on reaching this hop index. */
  dropAt?: number
  dropTag?: Text
  /** A line for a part's log each time this trip is sent. */
  log?: { node: string; line: Text; tone?: Tone }
}

/**
 * How a System design topic's live system moves: the real paths requests take through its own parts, the number
 * each part shows, and the file a part holds. A topic without a story falls back to the generic three-packet model.
 */
export interface Story {
  flows: StoryFlow[]
  readings: { node: string; label: string; value: (r: Reading) => number }[]
  config?: { node: string; path: string; text: (r: Reading) => string }
}

/** One file per topic in ./stories, named by the topic id and exporting its Story as default. */
const files = import.meta.glob<Story>('./stories/*.ts', { eager: true, import: 'default' })

export const SYSTEM_DESIGN_STORIES: Partial<Record<SystemDesignTopic, Story>> = Object.fromEntries(
  Object.entries(files).map(([path, story]) => [path.replace(/^.*\/(.+)\.ts$/, '$1'), story]),
)
